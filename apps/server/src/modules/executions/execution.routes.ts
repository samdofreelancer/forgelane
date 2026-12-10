import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerDependencies } from '../../dependencies';
import { AgentHostError } from '../../host/agent-host-client';
import { ExecutionServiceError } from './execution.service';

const taskParams = z.object({ taskId: z.string().uuid() });
const sessionParams = z.object({ sessionId: z.string().uuid() });
const modelSchema = z
  .object({
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    variant: z.string().optional(),
  })
  .strict();
const startBody = z.object({ model: modelSchema.optional() }).strict();
const messageBody = z
  .object({ text: z.string().trim().min(1).max(100_000), model: modelSchema.optional() })
  .strict();

function sendError(
  reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof ExecutionServiceError) {
    return reply.code(error.status).send({ error: error.code, message: error.message });
  }
  if (error instanceof AgentHostError) {
    if (error.code === 'workspace_not_found') {
      return reply
        .code(409)
        .send({
          error: 'workspace_not_connected',
          message: 'This project workspace is no longer registered with Agent Host. Reconnect the workspace to continue.',
        });
    }
    return reply.code(502).send({ error: 'agent_host_error', message: error.message });
  }
  return reply.code(500).send({ error: 'internal_error' });
}

export async function registerExecutionRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.get('/api/workspaces', async (_request, reply) => {
    try {
      return reply.send(await dependencies.executionService.listWorkspaces());
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/api/tasks/:taskId/models', async (request, reply) => {
    const params = taskParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      return reply.send(await dependencies.executionService.listModelsForTask(params.data.taskId));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/api/tasks/:taskId/session', async (request, reply) => {
    const params = taskParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      return reply.send(await dependencies.executionService.getSessionForTask(params.data.taskId));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/tasks/:taskId/executions', async (request, reply) => {
    const params = taskParams.safeParse(request.params);
    const body = startBody.safeParse(request.body ?? {});
    if (!params.success || !body.success) {
      return reply.code(400).send({
        error: 'validation_error',
        details: [
          ...(params.success ? [] : params.error.issues),
          ...(body.success ? [] : body.error.issues),
        ],
      });
    }
    try {
      const model = body.data.model
        ? {
            providerId: body.data.model.providerId,
            modelId: body.data.model.modelId,
            ...(body.data.model.variant ? { variant: body.data.model.variant } : {}),
          }
        : undefined;
      const result = await dependencies.executionService.startTask(
        params.data.taskId,
        model ? { model } : {},
      );
      return reply.code(result.alreadyRunning ? 200 : 201).send({
        execution: result.execution,
        session: result.session
          ? {
              id: result.session.id,
              title: result.session.title,
              provider: result.session.provider,
            }
          : null,
        task: result.task,
        alreadyRunning: result.alreadyRunning,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/api/sessions/:sessionId', async (request, reply) => {
    const params = sessionParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      const context = await dependencies.executionService.getSessionContext(params.data.sessionId);
      return reply.send({
        session: {
          id: context.session.id,
          title: context.session.title,
          provider: context.session.provider,
        },
        execution: context.execution,
        task: context.task,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/sessions/:sessionId/messages', async (request, reply) => {
    const params = sessionParams.safeParse(request.params);
    const body = messageBody.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({
        error: 'validation_error',
        details: [
          ...(params.success ? [] : params.error.issues),
          ...(body.success ? [] : body.error.issues),
        ],
      });
    }
    try {
      const model = body.data.model
        ? {
            providerId: body.data.model.providerId,
            modelId: body.data.model.modelId,
            ...(body.data.model.variant ? { variant: body.data.model.variant } : {}),
          }
        : undefined;
      return reply.code(202).send(
        await dependencies.executionService.sendMessage(params.data.sessionId, {
          text: body.data.text,
          ...(model ? { model } : {}),
        }),
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/sessions/:sessionId/stop', async (request, reply) => {
    const params = sessionParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      return reply.send(await dependencies.executionService.stopSession(params.data.sessionId));
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
