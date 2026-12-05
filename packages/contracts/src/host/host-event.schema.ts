import { z } from 'zod';

export const hostEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('execution.started'),
      executionId: z.string().uuid(),
      sessionId: z.string().min(1),
      provider: z.string().min(1),
      occurredAt: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      type: z.literal('provider.event'),
      provider: z.string().min(1),
      providerEventId: z.string().optional(),
      sessionId: z.string().optional(),
      eventType: z.string().min(1),
      payload: z.unknown(),
      occurredAt: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('host.error'),
      code: z.string().min(1),
      message: z.string().min(1),
      executionId: z.string().uuid().optional(),
      occurredAt: z.number().int().nonnegative(),
    })
    .strict(),
]);

export type HostEvent = z.infer<typeof hostEventSchema>;
