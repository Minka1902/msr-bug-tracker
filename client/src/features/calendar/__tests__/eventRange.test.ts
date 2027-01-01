import { describe, expect, it } from 'vitest';
import { formatWhen, fromLocalInputs } from '../calendarDates';
import { moveStart, rangeErrorOf, rangeFormOf, rangeOf } from '../eventRange';

const camping = {
  allDay: true,
  startDate: '2027-05-06',
  startTime: '09:00',
  endDate: '2027-05-08',
  endTime: '10:00',
};
const timed = { ...camping, allDay: false };

describe('event range', () => {
  it('sends the last day of an all-day range as the day after it, and reads it back', () => {
    const range = rangeOf(camping);
    expect(range).toEqual({ startsAt: '2027-05-06T00:00:00.000Z', endsAt: '2027-05-09T00:00:00.000Z' });
    expect(rangeFormOf({ ...range, allDay: true })).toMatchObject({
      startDate: '2027-05-06',
      endDate: '2027-05-08',
    });
  });

  it('uses local hours when it is not all day', () => {
    expect(rangeOf(timed)).toEqual({
      startsAt: fromLocalInputs('2027-05-06', '09:00'),
      endsAt: fromLocalInputs('2027-05-08', '10:00'),
    });
  });

  it('keeps the length when the start moves', () => {
    expect(moveStart(camping, '2027-06-01', '09:00')).toMatchObject({
      startDate: '2027-06-01',
      endDate: '2027-06-03',
    });
    expect(moveStart(timed, '2027-06-01', '12:00')).toMatchObject({
      endDate: '2027-06-03',
      endTime: '13:00',
    });
  });

  it('explains a missing date, a missing time and a wrong order', () => {
    expect(rangeErrorOf(camping)).toBeUndefined();
    expect(rangeErrorOf({ ...camping, startDate: '' })).toBe('Pick a date');
    expect(rangeErrorOf({ ...timed, endTime: '' })).toBe('Pick a time');
    expect(rangeErrorOf({ ...timed, endDate: '2027-05-06', endTime: '08:00' })).toBe(
      'The end must be after the start',
    );
  });
});

describe('formatWhen', () => {
  it('names both days when hours span several days', () => {
    expect(formatWhen({ ...rangeOf(timed), allDay: false })).toBe('Thu, May 6 · 09:00 – Sat, May 8 · 10:00');
    expect(formatWhen({ ...rangeOf({ ...timed, endDate: '2027-05-06' }), allDay: false })).toBe(
      'Thu, May 6 · 09:00–10:00',
    );
  });
});
