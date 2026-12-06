import cookie from '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import { isAllowedTailscaleUser } from './auth/tailscale-auth';
import type { ServerDependencies } from './dependencies';
import { registerApprovalRoutes } from './modules/approvals/approval.routes';
import { registerAuthRoutes } from './modules/auth/auth.routes';
import { registerEventStreamRoutes } from './modules/events/event-stream.routes';
import { registerHostEventRoutes } from './modules/events/host-event.routes';
import { registerExecutionRoutes } from './modules/executions/execution.routes';
import { registerProjectRoutes } from './modules/projects/project.routes';
import { registerReviewRoutes } from './modules/reviews/review.routes';
import { registerTaskRoutes } from './modules/tasks/task.routes';

export async function buildServer(dependencies: ServerDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie);

  app.get('/health', async () => ({ status: 'ok' }));

  app.addHook('preHandler', async (request, reply) => {
    const path = request.url.split('?')[0];
    if (path === '/health' || path === '/api/auth/session' || path === '/api/host/events') return;

    if (isAllowedTailscaleUser(request, dependencies.tailscaleAuth)) return;

    const authorization = request.headers.authorization;
    const token =
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
        ? authorization.slice('Bearer '.length)
        : (Reflect.get(request.cookies, 'forgelane_session') as string | undefined);

    if (!(await dependencies.auth.authenticate(token))) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
  });

  await registerAuthRoutes(app, dependencies);
  await registerProjectRoutes(app, dependencies);
  await registerTaskRoutes(app, dependencies);
  await registerExecutionRoutes(app, dependencies);
  await registerApprovalRoutes(app, dependencies);
  await registerReviewRoutes(app, dependencies);
  await registerHostEventRoutes(app, dependencies);
  await registerEventStreamRoutes(app, dependencies);

  return app;
}
