import { z } from 'zod';

export const attachmentFromUrlSchema = z.object({
  url: z.url().max(4000),
  taskId: z.uuid().optional(),
});
