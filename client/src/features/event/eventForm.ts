import type { Difficulty, EventType } from '@msr/shared/events';
import type { EventInput } from '@msr/shared/schemas/event';
import type { EventDetail } from '@msr/shared/types';
import { todayIso } from '../../lib/dates';
import { allDayRange, rangeErrorOf, rangeFormOf, rangeOf, type RangeForm } from '../calendar/eventRange';

export interface EventForm extends RangeForm {
  type: EventType;
  location: string;
  meetingPoint: string;
  link: string;
  distanceKm: string;
  climbM: string;
  difficulty: Difficulty | null;
}

const numberOf = (value: string) => (value.trim() ? Number(value) : null);

export const newEventForm = (): EventForm => ({
  ...allDayRange(todayIso()),
  type: 'meal',
  location: '',
  meetingPoint: '',
  link: '',
  distanceKm: '',
  climbM: '',
  difficulty: null,
});

export const eventFormOf = (event: EventDetail): EventForm => ({
  ...rangeFormOf(event),
  type: event.type,
  location: event.location,
  meetingPoint: event.meetingPoint,
  link: event.link ?? '',
  distanceKm: event.distanceKm?.toString() ?? '',
  climbM: event.climbM?.toString() ?? '',
  difficulty: event.difficulty,
});

export const eventInputOf = (form: EventForm): EventInput | undefined =>
  rangeErrorOf(form)
    ? undefined
    : {
        ...rangeOf(form),
        type: form.type,
        allDay: form.allDay,
        location: form.location.trim(),
        meetingPoint: form.meetingPoint.trim(),
        link: form.link.trim() || null,
        distanceKm: numberOf(form.distanceKm),
        climbM: numberOf(form.climbM),
        difficulty: form.difficulty,
      };
