import { z } from 'zod';

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).optional(),
  })
  .strict();

export const taskChecklistItemSchema = z.object({
  id: z.string().uuid(),
  text: z.string().trim().min(1).max(500),
  completed: z.boolean(),
});

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 0));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === (month ?? 0) - 1 &&
      date.getUTCDate() === day
    );
  }, 'Expected a valid calendar date in YYYY-MM-DD format');

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(20_000).nullable().optional(),
    checklist: z.array(taskChecklistItemSchema).max(100).optional(),
    dueDate: dateOnlySchema.nullable().optional(),
    labelIds: z.array(z.string().uuid()).max(100).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one task field must be provided');

export const taskParamsSchema = z.object({
  taskId: z.string().uuid(),
});

export const taskSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  checklist: z.array(taskChecklistItemSchema).default([]),
  labels: z
    .array(
      z.object({
        id: z.string().uuid(),
        projectId: z.string().uuid(),
        name: z.string(),
        color: z.string(),
      }),
    )
    .default([]),
  dueDate: z.string().nullable().default(null),
  status: z.enum(['open', 'in_progress', 'review', 'monitoring', 'done']),
  currentExecutionId: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type CreateTaskRequest = z.infer<typeof createTaskSchema>;
