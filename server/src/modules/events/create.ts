import { randomUUID } from 'node:crypto';
import { generateNKeysBetween } from 'fractional-indexing';
import { addDays, zonedMidnight } from '@msr/shared/calendar';
import { EVENT_META } from '@msr/shared/events';
import type { EventInput } from '@msr/shared/schemas/event';
import { bulkInsert } from '../../db/bulkInsert';
import { query, type Db } from '../../db/pool';
import { badRequest } from '../../lib/httpError';
import { insertEvent, normalizeRange } from '../calendar/service';

interface NewProjectEvent {
  projectId: string;
  hostId: string;
  name: string;
  timezone: string;
  statusId: string;
}

const INSERT_DETAILS = `
  INSERT INTO project_events (project_id, calendar_event_id, type, meeting_point, link, distance_km, climb_m, difficulty)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;
const SET_TASK_COUNT = 'UPDATE projects SET task_seq = $2 WHERE id = $1';

const localDay = (instant: string | number, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(instant));

export const createProjectEvent = async (
  db: Db,
  { projectId, hostId, name, timezone, statusId }: NewProjectEvent,
  input: EventInput,
) => {
  const range = normalizeRange(input.startsAt, input.endsAt, input.allDay);
  const ends = input.allDay ? zonedMidnight(range.endsAt.slice(0, 10), timezone) : Date.parse(range.endsAt);
  if (ends <= Date.now()) throw badRequest("Pick a date that hasn't passed yet");
  const { lists, tasks } = EVENT_META[input.type];
  const today = localDay(Date.now(), timezone);
  const day = input.allDay ? range.startsAt.slice(0, 10) : localDay(range.startsAt, timezone);

  const calendarEventId = await insertEvent(
    {
      ...range,
      ownerId: null,
      projectId,
      createdBy: hostId,
      title: name,
      description: '',
      location: input.location,
      allDay: input.allDay,
      important: false,
      attendeeIds: [],
      appointment: false,
      reminders: [],
      external: null,
    },
    db,
  );
  await query(
    INSERT_DETAILS,
    [
      projectId,
      calendarEventId,
      input.type,
      input.meetingPoint,
      input.link,
      input.distanceKm,
      input.climbM,
      input.difficulty,
    ],
    db,
  );

  const listPositions = generateNKeysBetween(null, null, lists.length);
  const listRows = lists.map((list, index) => ({
    id: randomUUID(),
    project_id: projectId,
    name: list.name,
    position: listPositions[index],
  }));
  await bulkInsert(
    db,
    'shopping_lists',
    [
      { name: 'id', type: 'uuid' },
      { name: 'project_id', type: 'uuid' },
      { name: 'name', type: 'text' },
      { name: 'position', type: 'text' },
    ],
    listRows,
  );
  await bulkInsert(
    db,
    'shopping_items',
    [
      { name: 'list_id', type: 'uuid' },
      { name: 'name', type: 'text' },
      { name: 'added_by', type: 'uuid' },
      { name: 'position', type: 'text' },
    ],
    lists.flatMap(({ items }, index) => {
      const positions = generateNKeysBetween(null, null, items.length);
      return items.map((item, at) => ({
        list_id: listRows[index]!.id,
        name: item,
        added_by: hostId,
        position: positions[at],
      }));
    }),
  );

  const taskPositions = generateNKeysBetween(null, null, tasks.length);
  const taskRows = tasks.map(({ title, offset }, index) => {
    const due = addDays(day, offset);
    return {
      id: randomUUID(),
      project_id: projectId,
      number: index + 1,
      title,
      status_id: statusId,
      reporter_id: hostId,
      due_date: due < today ? today : due,
      event_offset: offset,
      position: taskPositions[index],
    };
  });
  await bulkInsert(
    db,
    'tasks',
    [
      { name: 'id', type: 'uuid' },
      { name: 'project_id', type: 'uuid' },
      { name: 'number', type: 'int' },
      { name: 'title', type: 'text' },
      { name: 'status_id', type: 'uuid' },
      { name: 'reporter_id', type: 'uuid' },
      { name: 'due_date', type: 'date' },
      { name: 'event_offset', type: 'int' },
      { name: 'position', type: 'text' },
    ],
    taskRows,
  );
  await bulkInsert(
    db,
    'task_activity',
    [
      { name: 'project_id', type: 'uuid' },
      { name: 'task_id', type: 'uuid' },
      { name: 'actor_id', type: 'uuid' },
      { name: 'action', type: 'text' },
    ],
    taskRows.map((task) => ({
      project_id: projectId,
      task_id: task.id,
      actor_id: hostId,
      action: 'created',
    })),
  );
  await query(SET_TASK_COUNT, [projectId, tasks.length], db);
};
