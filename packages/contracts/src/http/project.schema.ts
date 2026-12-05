import { z } from 'zod';

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    workspaceId: z.string().min(1).nullable().optional(),
  })
  .strict();

export const projectParamsSchema = z.object({
  projectId: z.string().uuid(),
});

export const projectSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  workspaceId: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type CreateProjectRequest = z.infer<typeof createProjectSchema>;
