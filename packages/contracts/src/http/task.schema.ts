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

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(20_000).nullable().optional(),
    checklist: z.array(taskChecklistItemSchema).max(100).optional(),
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
  status: z.enum(['open', 'in_progress', 'review', 'monitoring', 'done']),
  currentExecutionId: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type CreateTaskRequest = z.infer<typeof createTaskSchema>;
