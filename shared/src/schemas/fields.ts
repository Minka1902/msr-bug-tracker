import { z } from 'zod';

export const httpUrlSchema = z
  .union([
    z.literal(''),
    z.url({ protocol: /^https?$/, error: 'Enter a full link starting with http:// or https://' }).max(2048),
  ])
  .nullable()
  .transform((value) => value || null);

export const instantSchema = z.iso.datetime({ offset: true });

export const endsAfterStart = (value: { startsAt?: string; endsAt?: string }) =>
  !value.startsAt || !value.endsAt || Date.parse(value.endsAt) >= Date.parse(value.startsAt);
export const END_ORDER = { path: ['endsAt'], message: 'The end must be after the start' };
