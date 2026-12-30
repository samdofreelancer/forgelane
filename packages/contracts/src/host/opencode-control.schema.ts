import { z } from 'zod';

export const openCodeConnectionStatusSchema = z
  .object({
    state: z.enum([
      'initializing',
      'disconnected',
      'connecting',
      'connected',
      'disconnecting',
      'error',
    ]),
    autoConnect: z.boolean().nullable(),
    version: z.string().optional(),
    message: z.string().optional(),
    activeExecutions: z.number().int().nonnegative().optional(),
  })
  .strict();

export const autoConnectPreferenceSchema = z.object({ enabled: z.boolean() }).strict();

export type OpenCodeConnectionStatus = z.infer<typeof openCodeConnectionStatusSchema>;
export type AutoConnectPreference = z.infer<typeof autoConnectPreferenceSchema>;
