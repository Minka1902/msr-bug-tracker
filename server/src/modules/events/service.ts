import type { Difficulty, EventType, Rsvp } from '@msr/shared/events';
import type {
  NamedGuestInput,
  RsvpInput,
  UpdateEventDetailsInput,
  UpdateNamedGuestInput,
} from '@msr/shared/schemas/event';
import type { EventDetail, EventGuest } from '@msr/shared/types';
import { query, queryOne, transaction } from '../../db/pool';
import { badRequest } from '../../lib/httpError';
import { getEvent, normalizeRange, saveEvent } from '../calendar/service';
import { avatarUrl } from '../users/service';

interface DetailRow {
  type: EventType;
  starts_at: Date;
  ends_at: Date;
  all_day: boolean;
  location: string;
  meeting_point: string;
  link: string | null;
  distance_km: number | null;
  climb_m: number | null;
  difficulty: Difficulty | null;
}

interface GuestRow {
  id: string;
  user_id: string | null;
  name: string;
  avatar_key: string | null;
  rsvp: Rsvp;
  extra: number;
  diet: string;
  needs_ride: boolean;
}

const COLUMNS = {
  meetingPoint: 'meeting_point',
  link: 'link',
  distanceKm: 'distance_km',
  climbM: 'climb_m',
  difficulty: 'difficulty',
} as const satisfies Partial<Record<keyof UpdateEventDetailsInput, string>>;
const FIELDS = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[];

const CALENDAR_ID = 'SELECT calendar_event_id AS id FROM project_events WHERE project_id = $1 FOR UPDATE';
const GET_DETAILS = `
  SELECT e.type, c.starts_at, c.ends_at, c.all_day, c.location, e.meeting_point, e.link, e.distance_km, e.climb_m, e.difficulty
  FROM project_events e JOIN calendar_events c ON c.id = e.calendar_event_id
  WHERE e.project_id = $1`;
const LIST_GUESTS = `
  SELECT g.id, g.user_id, coalesce(u.name, g.name) AS name, u.avatar_key, g.rsvp, g.extra, g.diet, g.needs_ride
  FROM event_guests g LEFT JOIN users u ON u.id = g.user_id
  WHERE g.project_id = $1
  ORDER BY g.user_id IS NULL, g.created_at, name`;

const ANSWER = `
  UPDATE event_guests SET rsvp = $3, extra = $4, diet = $5, needs_ride = $6
  WHERE project_id = $1 AND user_id = $2 RETURNING id, rsvp`;
const ADD_NAMED = 'INSERT INTO event_guests (project_id, name, rsvp) VALUES ($1, $2, $3)';
const UPDATE_NAMED = `
  UPDATE event_guests SET name = coalesce($3, name), rsvp = coalesce($4, rsvp)
  WHERE id = $2 AND project_id = $1 AND user_id IS NULL RETURNING id, rsvp`;
const DELETE_NAMED =
  'DELETE FROM event_guests WHERE id = $2 AND project_id = $1 AND user_id IS NULL RETURNING id';
const FREE_ITEMS = 'DELETE FROM item_claims WHERE guest_id = $1';

const toGuest = (row: GuestRow): EventGuest => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  avatarUrl: row.user_id && avatarUrl(row.user_id, row.avatar_key),
  rsvp: row.rsvp,
  extra: row.extra,
  diet: row.diet,
  needsRide: row.needs_ride,
});

export const getProjectEvent = async (projectId: string): Promise<EventDetail> => {
  const [found, rows] = await Promise.all([
    queryOne<DetailRow>(GET_DETAILS, [projectId]),
    query<GuestRow>(LIST_GUESTS, [projectId]),
  ]);
  const details = found!;
  return {
    type: details.type,
    startsAt: details.starts_at.toISOString(),
    endsAt: details.ends_at.toISOString(),
    allDay: details.all_day,
    location: details.location,
    meetingPoint: details.meeting_point,
    link: details.link,
    distanceKm: details.distance_km,
    climbM: details.climb_m,
    difficulty: details.difficulty,
    headcount: rows.reduce((sum, row) => (row.rsvp === 'going' ? sum + 1 + row.extra : sum), 0),
    guests: rows.map(toGuest),
  };
};

export const updateProjectEvent = (projectId: string, input: UpdateEventDetailsInput, actorId: string) =>
  transaction(async (db) => {
    const calendar = (await queryOne<{ id: string }>(CALENDAR_ID, [projectId], db))!;
    const event = (await getEvent(calendar.id, db))!;
    const allDay = input.allDay ?? event.all_day;
    const range = normalizeRange(
      input.startsAt ?? event.starts_at.toISOString(),
      input.endsAt ?? event.ends_at.toISOString(),
      allDay,
    );
    if (range.endsAt < range.startsAt) throw badRequest('The end must be after the start');
    await saveEvent(
      db,
      event,
      {
        title: event.title,
        description: event.description,
        location: input.location ?? event.location,
        allDay,
        important: event.is_important,
        appointment: event.is_appointment,
        reminders: event.reminders,
        ...range,
      },
      event.etag,
      actorId,
    );
    const fields = FIELDS.filter((field) => input[field] !== undefined);
    if (fields.length)
      await query(
        `UPDATE project_events SET ${fields.map((field, index) => `${COLUMNS[field]} = $${index + 2}`).join(', ')} WHERE project_id = $1`,
        [projectId, ...fields.map((field) => input[field])],
        db,
      );
  });

/** Saves an answer, and frees what the guest was bringing when they can't come. */
const saveAnswer = (sql: string, values: unknown[]) =>
  transaction(async (db) => {
    const guest = await queryOne<{ id: string; rsvp: Rsvp }>(sql, values, db);
    if (guest?.rsvp === 'declined') await query(FREE_ITEMS, [guest.id], db);
    return !!guest;
  });

export const answerRsvp = (
  projectId: string,
  userId: string,
  { rsvp, extra, diet, needsRide }: RsvpInput,
) => {
  const comes = rsvp !== 'declined';
  return saveAnswer(ANSWER, [projectId, userId, rsvp, comes ? extra : 0, diet, comes && needsRide]);
};

export const addNamedGuest = (projectId: string, { name, rsvp }: NamedGuestInput) =>
  query(ADD_NAMED, [projectId, name, rsvp]);

export const updateNamedGuest = (projectId: string, guestId: string, input: UpdateNamedGuestInput) =>
  saveAnswer(UPDATE_NAMED, [projectId, guestId, input.name ?? null, input.rsvp ?? null]);

export const deleteNamedGuest = (projectId: string, guestId: string) =>
  queryOne(DELETE_NAMED, [projectId, guestId]).then(Boolean);
