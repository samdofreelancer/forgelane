import { hostCommandSchema } from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import type { HostAuth } from './host-auth';
import type { ExecutionManager } from './runtime/execution-manager';
import { UnsupportedProviderCapabilityError } from './runtime/execution-manager';
import { WorkspaceNotRegisteredError, type WorkspaceRegistry } from './runtime/workspace-registry';

export interface HostServerDependencies {
  auth: HostAuth;
  workspaces: WorkspaceRegistry;
  executionManager: Pick<ExecutionManager, 'execute' | 'listModels' | 'listPendingApprovals'>;
}

export async function buildHostServer(
  dependencies: HostServerDependencies,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ status: 'ok' }));
  app.addHook('preHandler', async (request, reply) => {
    if (request.url.split('?')[0] === '/health') return;
    if (!dependencies.auth.authenticate(request.headers.authorization)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
  });

  app.get('/workspaces', async (_request, reply) => {
    return reply.send(dependencies.workspaces.list().map(({ workspaceId }) => ({ workspaceId })));
  });

  app.get('/workspaces/:workspaceId/models', async (request, reply) => {
    const workspaceId = (request.params as { workspaceId?: string }).workspaceId;
    if (!workspaceId) return reply.code(400).send({ error: 'validation_error' });
    try {
      const directory = await dependencies.workspaces.resolve(workspaceId);
      return reply.send(await dependencies.executionManager.listModels(directory));
    } catch (error) {
      if (error instanceof WorkspaceNotRegisteredError)
        return reply.code(404).send({ error: 'workspace_not_found' });
      throw error;
    }
  });

  app.get('/workspaces/:workspaceId/sessions/:sessionId/approvals', async (request, reply) => {
    const params = request.params as { workspaceId?: string; sessionId?: string };
    if (!params.workspaceId || !params.sessionId) {
      return reply.code(400).send({ error: 'validation_error' });
    }
    try {
      await dependencies.workspaces.resolve(params.workspaceId);
      return reply.send(await dependencies.executionManager.listPendingApprovals(params.sessionId));
    } catch (error) {
      if (error instanceof WorkspaceNotRegisteredError) {
        return reply.code(404).send({ error: 'workspace_not_found' });
      }
      throw error;
    }
  });

  app.post('/commands', async (request, reply) => {
    const parsed = hostCommandSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation_error', details: parsed.error.issues });
    }
    let directory: string;
    try {
      directory = await dependencies.workspaces.resolve(parsed.data.workspaceId);
    } catch (error) {
      if (error instanceof WorkspaceNotRegisteredError) {
        return reply.code(404).send({ error: 'workspace_not_found' });
      }
      throw error;
    }
    let result: unknown;
    try {
      result = await dependencies.executionManager.execute(parsed.data, directory);
    } catch (error) {
      if (error instanceof UnsupportedProviderCapabilityError) {
        return reply.code(501).send({ error: 'unsupported_capability', message: error.message });
      }
      throw error;
    }
    return reply.send(result ?? { accepted: true });
  });

  return app;
}
