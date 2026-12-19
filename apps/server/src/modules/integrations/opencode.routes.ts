import {
  autoConnectPreferenceSchema,
  openCodeConnectionStatusSchema,
} from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';
import { AgentHostError } from '../../host/agent-host-client';
import { ExecutionServiceError } from '../executions/execution.service';

function sendError(
  reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof ExecutionServiceError) {
    return reply.code(error.status).send({ error: error.code, message: error.message });
  }
  if (error instanceof AgentHostError) {
    const isOpenCodeError = error.code.startsWith('opencode_');
    const status = isOpenCodeError ? error.status : 502;
    const code = isOpenCodeError ? error.code : 'agent_host_unavailable';
    return reply.code(status).send({ error: code, message: error.message });
  }
  return reply.code(500).send({ error: 'internal_error' });
}

export async function registerOpenCodeIntegrationRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.get('/api/integrations/opencode', async (_request, reply) => {
    try {
      const status = openCodeConnectionStatusSchema.parse(
        await dependencies.executionService.getOpenCodeStatus(),
      );
      return reply.send(status);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/integrations/opencode/connect', async (_request, reply) => {
    try {
      return reply.send(
        openCodeConnectionStatusSchema.parse(
          await dependencies.executionService.connectOpenCode(),
        ),
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/integrations/opencode/disconnect', async (_request, reply) => {
    try {
      return reply.send(
        openCodeConnectionStatusSchema.parse(
          await dependencies.executionService.disconnectOpenCode(),
        ),
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put('/api/integrations/opencode/auto-connect', async (request, reply) => {
    const body = autoConnectPreferenceSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: 'validation_error', details: body.error.issues });
    }
    try {
      return reply.send(
        openCodeConnectionStatusSchema.parse(
          await dependencies.executionService.setOpenCodeAutoConnect(body.data.enabled),
        ),
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
