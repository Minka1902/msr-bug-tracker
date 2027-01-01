import { z } from 'zod';
import { DIVIDER_WIDTHS, EMBLEM_PATTERNS, EMBLEM_SHAPES, PATTERN_PARTS } from '../emblem';
import { STATUS_CATEGORIES, WORKFLOWS } from '../enums';
import { PROJECT_KEY_REGEX } from '../identifiers';
import { PROJECT_MODULES } from '../modules';
import { ALL_PERMISSIONS } from '../permissions';
import { emailSchema } from './auth';
import { eventInputSchema } from './event';
import { httpUrlSchema } from './fields';

export const projectKeySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(PROJECT_KEY_REGEX, 'Use 2–6 letters or digits, starting with a letter');
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a color');
export const iconSchema = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Pick an icon');
export const uuidSchema = z.uuid();
export const emblemSchema = z
  .object({
    shape: z.enum(EMBLEM_SHAPES),
    pattern: z.enum(EMBLEM_PATTERNS),
    colors: z.array(colorSchema).min(1).max(4),
    divider: z.object({
      color: colorSchema,
      width: z.literal([...DIVIDER_WIDTHS]),
    }),
    iconColor: colorSchema,
    showIcon: z.boolean(),
  })
  .refine((emblem) => emblem.colors.length === PATTERN_PARTS[emblem.pattern], {
    path: ['colors'],
    message: 'Pick one color for each part',
  });
export const positionSchema = z.string().min(1).max(64);

const projectFields = {
  name: z.string().trim().min(1, 'Name is required').max(80),
  description: z.string().trim().max(2000),
  color: colorSchema,
  icon: iconSchema,
  emblem: emblemSchema.nullable().optional(),
  liveUrl: httpUrlSchema.optional(),
  repoUrl: httpUrlSchema.optional(),
};

export const createProjectSchema = z
  .object({
    ...projectFields,
    key: projectKeySchema,
    module: z.enum(PROJECT_MODULES).default('software'),
    description: projectFields.description.default(''),
    event: eventInputSchema.optional(),
  })
  .refine((value) => (value.module === 'event') === !!value.event, {
    path: ['event'],
    message: 'An event needs a type and a date, and only events have them',
  });
export const AI_INSTRUCTIONS_MAX = 4000;
const instructionText = z
  .string()
  .trim()
  .max(AI_INSTRUCTIONS_MAX, `Keep it under ${AI_INSTRUCTIONS_MAX} characters`);
export const aiInstructionsSchema = z.object({ start: instructionText, finish: instructionText });

export const projectDetailsSchema = z.object(projectFields);
export const updateProjectSchema = projectDetailsSchema
  .extend({ aiInstructions: aiInstructionsSchema.partial() })
  .partial()
  .strict();
export const favoriteSchema = z.object({ favorite: z.boolean() });

const statusName = z.string().trim().min(1, 'Name is required').max(40);

export const createStatusSchema = z.object({
  workflow: z.enum(WORKFLOWS),
  name: statusName,
  color: colorSchema,
  category: z.enum(STATUS_CATEGORIES),
});
export const updateStatusSchema = z
  .object({
    name: statusName,
    color: colorSchema,
    category: z.enum(STATUS_CATEGORIES),
    position: positionSchema,
  })
  .partial()
  .strict();
export const deleteStatusSchema = z.object({ moveTo: uuidSchema });

export const labelSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(40),
  color: colorSchema,
});
export const updateLabelSchema = labelSchema.partial().strict();

export const permissionMaskSchema = z
  .number()
  .int()
  .min(0)
  .refine((mask) => (mask & ~ALL_PERMISSIONS) === 0, 'Unknown permission');

export const createRoleSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(40),
  permissions: permissionMaskSchema,
});
export const updateRoleSchema = createRoleSchema.partial().strict();
export const deleteRoleSchema = z.object({ reassignToRoleId: uuidSchema });

export const addMemberSchema = z.object({ email: emailSchema, roleId: uuidSchema });

const inviteFields = {
  email: emailSchema.optional(),
  maxUses: z.number().int().min(1).max(500).nullable().default(1),
  expiresInDays: z.number().int().min(1).max(30).default(7),
};
export const createInviteSchema = z.object(inviteFields);
export const createProjectInviteSchema = z.object({ ...inviteFields, roleId: uuidSchema });
export const updateMemberSchema = z.object({ roleId: uuidSchema });

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
