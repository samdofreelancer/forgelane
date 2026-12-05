import { z } from 'zod';

const workspaceId = z.string().min(1).max(128);
const sessionId = z.string().min(1).max(256);
const modelSelection = z
  .object({
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    variant: z.string().optional(),
  })
  .strict();

export const hostCommandSchema = z.union([
  z
    .object({
      type: z.literal('create_execution'),
      executionId: z.string().uuid(),
      workspaceId,
      title: z.string().trim().min(1).max(200),
      model: modelSelection.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('resume_session'),
      workspaceId,
      sessionId,
    })
    .strict(),
  z
    .object({
      type: z.literal('send_message'),
      workspaceId,
      sessionId,
      text: z.string().trim().min(1).max(50_000),
      delivery: z.enum(['steer', 'queue']).optional(),
      model: modelSelection.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('stop_session'),
      workspaceId,
      sessionId,
    })
    .strict(),
  z
    .object({
      type: z.literal('resolve_approval'),
      workspaceId,
      sessionId,
      kind: z.literal('permission'),
      requestId: z.string().min(1),
      decision: z.enum(['once', 'always', 'reject']),
      message: z.string().max(10_000).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('resolve_approval'),
      workspaceId,
      sessionId,
      kind: z.literal('question'),
      requestId: z.string().min(1),
      answer: z.record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
      ),
    })
    .strict(),
]);

export type HostCommand = z.infer<typeof hostCommandSchema>;
