import { hostEventSchema } from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';

export async function registerHostEventRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.post('/api/host/events', async (request, reply) => {
    const authorization = request.headers.authorization;
    const token =
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
        ? authorization.slice('Bearer '.length)
        : undefined;
    if (!(await dependencies.hostAuth.authenticate(token))) {
      return reply.code(401).send({ error: 'host_unauthorized' });
    }

    const parsed = hostEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation_error', details: parsed.error.issues });
    }
    const result = await dependencies.hostEventIngest.handle(parsed.data);
    if (!result.accepted) {
      return reply
        .code(result.reason === 'session_not_found' ? 409 : 400)
        .send({ error: result.reason });
    }
    return reply.code(202).send(result);
  });
}
