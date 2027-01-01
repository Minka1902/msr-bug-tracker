import { z } from 'zod';
import { DIFFICULTIES, EVENT_TYPES, EXTRA_GUESTS_MAX, NAMED_RSVPS, RSVP_ANSWERS } from '../events';
import { END_ORDER, endsAfterStart, httpUrlSchema, instantSchema } from './fields';

const guestName = z.string().trim().min(1, 'Add a name').max(120);

const detailFields = {
  startsAt: instantSchema,
  endsAt: instantSchema,
  allDay: z.boolean(),
  location: z.string().trim().max(300),
  meetingPoint: z.string().trim().max(300),
  link: httpUrlSchema,
  distanceKm: z.number().min(0).max(1000).nullable(),
  climbM: z.int().min(0).max(10_000).nullable(),
  difficulty: z.enum(DIFFICULTIES).nullable(),
};

export const eventInputSchema = z
  .object({
    ...detailFields,
    type: z.enum(EVENT_TYPES),
    location: detailFields.location.default(''),
    meetingPoint: detailFields.meetingPoint.default(''),
    link: detailFields.link.default(null),
    distanceKm: detailFields.distanceKm.default(null),
    climbM: detailFields.climbM.default(null),
    difficulty: detailFields.difficulty.default(null),
  })
  .refine(endsAfterStart, END_ORDER);

export const updateEventDetailsSchema = z
  .object(detailFields)
  .partial()
  .strict()
  .refine(endsAfterStart, END_ORDER)
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const rsvpSchema = z.object({
  rsvp: z.enum(RSVP_ANSWERS),
  extra: z.int().min(0).max(EXTRA_GUESTS_MAX, `Bring at most ${EXTRA_GUESTS_MAX} people`).default(0),
  diet: z.string().trim().max(300).default(''),
  needsRide: z.boolean().default(false),
});

export const namedGuestSchema = z.object({ name: guestName, rsvp: z.enum(NAMED_RSVPS) });
export const updateNamedGuestSchema = namedGuestSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const claimSchema = z.object({
  guestId: z.uuid().optional(),
  brings: z.string().trim().max(120).default(''),
  recipeUrl: httpUrlSchema.default(null),
});

export type EventInput = z.infer<typeof eventInputSchema>;
export type UpdateEventDetailsInput = z.infer<typeof updateEventDetailsSchema>;
export type RsvpInput = z.infer<typeof rsvpSchema>;
export type NamedGuestInput = z.infer<typeof namedGuestSchema>;
export type UpdateNamedGuestInput = z.infer<typeof updateNamedGuestSchema>;
export type ClaimInput = z.infer<typeof claimSchema>;
