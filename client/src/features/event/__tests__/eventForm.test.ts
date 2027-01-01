import type { EventDetail } from '@msr/shared/types';
import { describe, expect, it } from 'vitest';
import { eventFormOf, eventInputOf, newEventForm } from '../eventForm';

const event: EventDetail = {
  type: 'hike',
  startsAt: '2027-05-06T00:00:00.000Z',
  endsAt: '2027-05-07T00:00:00.000Z',
  allDay: true,
  location: 'Nahal Amud',
  meetingPoint: 'North car park',
  link: 'https://trails.example/amud',
  distanceKm: 12.5,
  climbM: 0,
  difficulty: 'moderate',
  headcount: 1,
  guests: [],
};

describe('event form', () => {
  it('reads an event and sends back the same details', () => {
    const { headcount: _headcount, guests: _guests, ...details } = event;
    expect(eventInputOf(eventFormOf(event))).toEqual(details);
  });

  it('sends empty fields as nothing', () => {
    expect(eventInputOf({ ...eventFormOf(event), link: ' ', distanceKm: '', climbM: '' })).toMatchObject({
      link: null,
      distanceKm: null,
      climbM: null,
    });
  });

  it('has no input until the dates make sense', () => {
    expect(eventInputOf(newEventForm())).toMatchObject({ type: 'meal', allDay: true });
    expect(eventInputOf({ ...newEventForm(), startDate: '' })).toBeUndefined();
  });
});
