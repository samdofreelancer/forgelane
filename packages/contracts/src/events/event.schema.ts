import { z } from 'zod';

export const sessionEventParamsSchema = z.object({
  sessionId: z.string().uuid(),
});

export const eventCursorSchema = z.object({
  after: z.coerce.number().int().nonnegative().default(0),
});
