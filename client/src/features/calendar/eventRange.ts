import { addDays, format, parseISO } from 'date-fns';
import type { CalendarItem } from '@msr/shared/types';
import { dayKey, fromLocalInputs, toLocalInputs } from './calendarDates';

export interface RangeForm {
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

const DAY_MS = 86_400_000;
const DEFAULT_TIMES = { startTime: '09:00', endTime: '10:00' };

export const allDayRange = (startDate: string, endDate = startDate): RangeForm => ({
  ...DEFAULT_TIMES,
  allDay: true,
  startDate,
  endDate,
});

export const rangeFormOf = (item: Pick<CalendarItem, 'startsAt' | 'endsAt' | 'allDay'>): RangeForm => {
  const start = toLocalInputs(item.startsAt, item.allDay);
  if (item.allDay) {
    const last = dayKey(addDays(parseISO(item.endsAt.slice(0, 10)), -1));
    return allDayRange(start.date, last < start.date ? start.date : last);
  }
  const end = toLocalInputs(item.endsAt, false);
  return {
    allDay: false,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
  };
};

export const rangeOf = (form: RangeForm) =>
  form.allDay
    ? {
        startsAt: `${form.startDate}T00:00:00.000Z`,
        endsAt: `${dayKey(addDays(parseISO(form.endDate < form.startDate ? form.startDate : form.endDate), 1))}T00:00:00.000Z`,
      }
    : {
        startsAt: fromLocalInputs(form.startDate, form.startTime),
        endsAt: fromLocalInputs(form.endDate, form.endTime),
      };

export const rangeErrorOf = (form: RangeForm) => {
  if (!form.startDate || !form.endDate) return 'Pick a date';
  if (form.allDay) return undefined;
  if (!form.startTime || !form.endTime) return 'Pick a time';
  const range = rangeOf(form);
  return Date.parse(range.endsAt) <= Date.parse(range.startsAt)
    ? 'The end must be after the start'
    : undefined;
};

/** Moves the start and keeps the length. */
export const moveStart = <T extends RangeForm>(form: T, date: string, time: string): T => {
  const next = { ...form, startDate: date, startTime: time };
  if (!date || (!form.allDay && !time) || rangeErrorOf(form)) return next;
  const range = rangeOf(form);
  const length = Date.parse(range.endsAt) - Date.parse(range.startsAt);
  const start = new Date(`${date}T${form.allDay ? '00:00' : time}`);
  const end = new Date(start.getTime() + (form.allDay ? length - DAY_MS : length));
  return { ...next, endDate: dayKey(end), endTime: form.allDay ? form.endTime : format(end, 'HH:mm') };
};
