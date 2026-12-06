import { createSessionSchema } from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import { isAllowedTailscaleUser } from '../../auth/tailscale-auth';
import type { ServerDependencies } from '../../dependencies';

const SESSION_COOKIE = 'forgelane_session';
export async function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.post('/api/auth/session', async (request, reply) => {
    const parsed = createSessionSchema.safeParse(request.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'validation_error', details: parsed.error.issues });
    if (!(await dependencies.auth.authenticate(parsed.data.token)))
      return reply.code(401).send({ error: 'invalid_credentials' });
    reply.setCookie(SESSION_COOKIE, parsed.data.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: Reflect.get(process.env, 'NODE_ENV') === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return reply.send({ authenticated: true });
  });
  app.get('/api/auth/session', async (request, reply) => {
    return reply.send({
      authenticated:
        isAllowedTailscaleUser(request, dependencies.tailscaleAuth) ||
        (await dependencies.auth.authenticate(request.cookies[SESSION_COOKIE])),
    });
  });
  app.delete('/api/auth/session', async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });
}
