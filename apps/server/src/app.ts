import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import type { ServerDependencies } from './dependencies';
import { registerApprovalRoutes } from './modules/approvals/approval.routes';
import { registerEventStreamRoutes } from './modules/events/event-stream.routes';
import { registerHostEventRoutes } from './modules/events/host-event.routes';
import { registerExecutionRoutes } from './modules/executions/execution.routes';
import { registerOpenCodeIntegrationRoutes } from './modules/integrations/opencode.routes';
import { registerProjectLabelRoutes } from './modules/labels/project-label.routes';
import { registerProjectRoutes } from './modules/projects/project.routes';
import { registerReviewRoutes } from './modules/reviews/review.routes';
import { registerTaskRoutes } from './modules/tasks/task.routes';

export async function buildServer(dependencies: ServerDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ status: 'ok' }));
  await registerProjectRoutes(app, dependencies);
  await registerTaskRoutes(app, dependencies);
  await registerProjectLabelRoutes(app, dependencies);
  await registerExecutionRoutes(app, dependencies);
  await registerOpenCodeIntegrationRoutes(app, dependencies);
  await registerApprovalRoutes(app, dependencies);
  await registerReviewRoutes(app, dependencies);
  await registerHostEventRoutes(app, dependencies);
  await registerEventStreamRoutes(app, dependencies);

  return app;
}
