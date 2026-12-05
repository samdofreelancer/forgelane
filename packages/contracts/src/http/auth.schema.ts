import { z } from 'zod';
export const createSessionSchema = z.object({ token: z.string().min(32).max(512) }).strict();
export const sessionStatusSchema = z.object({ authenticated: z.boolean() });
