import { describe, expect, it } from 'vitest';
import { EVENT_META, EVENT_TYPES } from '../src/events';
import { claimSchema, eventInputSchema, namedGuestSchema, rsvpSchema } from '../src/schemas/event';
import { createProjectSchema } from '../src/schemas/project';
import { createItemSchema, createListSchema } from '../src/schemas/shopping';

const range = { startsAt: '2027-05-01T00:00:00.000Z', endsAt: '2027-05-04T00:00:00.000Z', allDay: true };
const event = { type: 'camping', ...range };
const project = { name: 'Lake weekend', key: 'LAKE', color: '#112233', icon: 'sparkles' };

describe('event templates', () => {
  it('has five types, each with something to bring and something to do', () => {
    expect(EVENT_TYPES).toEqual(['meal', 'gathering', 'glamping', 'camping', 'hike']);
    for (const type of EVENT_TYPES) {
      expect(EVENT_META[type].lists.length, type).toBeGreaterThan(0);
      expect(EVENT_META[type].tasks.length, type).toBeGreaterThan(0);
    }
  });

  it('only seeds lists, items and tasks a person could also create', () => {
    for (const { lists, tasks } of Object.values(EVENT_META)) {
      for (const list of lists) {
        createListSchema.parse({ name: list.name });
        list.items.forEach((name) => createItemSchema.parse({ name }));
      }
      expect(tasks.every((task) => Number.isInteger(task.offset) && task.offset <= 0)).toBe(true);
    }
  });
});

describe('event input', () => {
  it('accepts several days and fills in the optional details', () => {
    expect(eventInputSchema.parse(event)).toEqual({
      ...event,
      location: '',
      meetingPoint: '',
      link: null,
      distanceKm: null,
      climbM: null,
      difficulty: null,
    });
  });

  it('needs a date, and an end after the start', () => {
    expect(eventInputSchema.safeParse({ type: 'camping' }).success).toBe(false);
    expect(
      eventInputSchema.safeParse({ ...event, startsAt: range.endsAt, endsAt: range.startsAt }).success,
    ).toBe(false);
  });

  it('belongs to event projects, and only to them', () => {
    expect(createProjectSchema.safeParse({ ...project, module: 'event', event }).success).toBe(true);
    expect(createProjectSchema.safeParse({ ...project, module: 'event' }).success).toBe(false);
    expect(createProjectSchema.safeParse({ ...project, module: 'software', event }).success).toBe(false);
  });
});

describe('guest answers', () => {
  it('lets members say maybe, but people recorded by name only come or not', () => {
    expect(rsvpSchema.parse({ rsvp: 'maybe' })).toEqual({
      rsvp: 'maybe',
      extra: 0,
      diet: '',
      needsRide: false,
    });
    expect(rsvpSchema.safeParse({ rsvp: 'pending' }).success).toBe(false);
    expect(rsvpSchema.safeParse({ rsvp: 'going', extra: 21 }).success).toBe(false);
    expect(namedGuestSchema.safeParse({ name: 'Grandma', rsvp: 'declined' }).success).toBe(true);
    expect(namedGuestSchema.safeParse({ name: 'Grandma', rsvp: 'maybe' }).success).toBe(false);
  });

  it('takes a dish and a web link for a recipe', () => {
    expect(claimSchema.parse({})).toEqual({ brings: '', recipeUrl: null });
    expect(claimSchema.safeParse({ recipeUrl: 'https://flavor-ai-recipes.base44.app/r/1' }).success).toBe(
      true,
    );
    expect(claimSchema.safeParse({ recipeUrl: 'javascript:alert(1)' }).success).toBe(false);
  });
});
