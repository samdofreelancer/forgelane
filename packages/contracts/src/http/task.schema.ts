import { z } from 'zod';

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).optional(),
  })
  .strict();

export const taskParamsSchema = z.object({
  taskId: z.string().uuid(),
});

export const taskSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  status: z.enum(['open', 'in_progress', 'review', 'monitoring', 'done']),
  currentExecutionId: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type CreateTaskRequest = z.infer<typeof createTaskSchema>;
