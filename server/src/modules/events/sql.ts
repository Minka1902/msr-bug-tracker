/** Both read the calendar event as `c` and its host as `u`: an all-day event follows the host's timezone. */
const HOST_ZONE = `coalesce(u.preferences->>'timezone', 'UTC')`;

export const EVENT_DAY = `(CASE WHEN c.all_day THEN c.starts_at AT TIME ZONE 'UTC' ELSE c.starts_at AT TIME ZONE ${HOST_ZONE} END)::date`;
export const EVENT_ENDS = `(CASE WHEN c.all_day THEN c.ends_at AT TIME ZONE 'UTC' AT TIME ZONE ${HOST_ZONE} ELSE c.ends_at END)`;
export const HOST_TODAY = `(now() AT TIME ZONE ${HOST_ZONE})::date`;
