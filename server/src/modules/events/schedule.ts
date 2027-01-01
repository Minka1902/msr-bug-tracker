import { query, queryOne, type Db } from '../../db/pool';
import { assertEventFits } from '../shop/service';
import { EVENT_DAY, EVENT_ENDS, HOST_TODAY } from './sql';

interface ProjectEventRow {
  project_id: string;
  owner_id: string;
  day: string;
  is_over: boolean;
}

const LOCK_EVENT = `
  SELECT e.project_id, p.owner_id, ${EVENT_DAY}::text AS day, ${EVENT_ENDS} <= now() AS is_over
  FROM project_events e
  JOIN calendar_events c ON c.id = e.calendar_event_id
  JOIN projects p ON p.id = e.project_id
  JOIN users u ON u.id = p.owner_id
  WHERE e.calendar_event_id = $1
  FOR UPDATE OF c`;
const MOVE_TASKS = `
  WITH event AS (
    SELECT e.project_id, ${EVENT_DAY} AS day, ${HOST_TODAY} AS today
    FROM project_events e
    JOIN calendar_events c ON c.id = e.calendar_event_id
    JOIN projects p ON p.id = e.project_id
    JOIN users u ON u.id = p.owner_id
    WHERE e.project_id = $1 AND ${EVENT_DAY} <> $2::date
  ), due AS (
    SELECT t.id, t.due_date AS old_due,
           greatest(event.today, coalesce(event.day + t.event_offset, t.due_date + (event.day - $2::date))) AS new_due
    FROM tasks t JOIN event ON event.project_id = t.project_id
    WHERE t.completed_at IS NULL AND t.due_date IS NOT NULL
  ), moved AS (
    UPDATE tasks t SET due_date = due.new_due, start_date = t.start_date + (due.new_due - due.old_due), updated_at = now()
    FROM due
    WHERE t.id = due.id AND due.new_due <> due.old_due
    RETURNING t.id, t.project_id, due.old_due, due.new_due
  )
  INSERT INTO task_activity (project_id, task_id, actor_id, action, field, old_value, new_value)
  SELECT project_id, id, $3, 'updated', 'dueDate', to_jsonb(old_due::text), to_jsonb(new_due::text) FROM moved`;

/** Changes the date of a calendar event and, when a project is about it, moves the project's open tasks along. */
export const reschedule = async (
  db: Db,
  calendarEventId: string,
  actorId: string,
  save: () => Promise<unknown>,
) => {
  const event = await queryOne<ProjectEventRow>(LOCK_EVENT, [calendarEventId], db);
  await save();
  if (!event) return;
  await query(MOVE_TASKS, [event.project_id, event.day, actorId], db);
  if (event.is_over) await assertEventFits(event.owner_id, event.project_id, db);
};
