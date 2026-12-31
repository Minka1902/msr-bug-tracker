import { z } from 'zod';

export const attachmentFromUrlSchema = z.object({
  url: z.url().max(4000),
  taskId: z.uuid().optional(),
});

export const downloadAttachmentsSchema = z.object({
  ids: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(z.uuid()))
    .optional(),
});
