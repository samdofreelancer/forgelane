import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerDependencies } from '../../dependencies';
import { ReviewServiceError } from './review.service';

const paramsSchema = z.object({ taskId: z.string().uuid() });
const modelSchema = z
  .object({
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    variant: z.string().optional(),
  })
  .strict();
const feedbackSchema = z
  .object({ feedback: z.string().trim().min(1).max(20_000), model: modelSchema.optional() })
  .strict();

function sendError(
  reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  error: unknown,
) {
  if (
    error instanceof ReviewServiceError ||
    (typeof error === 'object' && error !== null && 'status' in error && 'code' in error)
  ) {
    const detail = error as { status: number; code: string; message?: string };
    return reply
      .code(detail.status)
      .send({ error: detail.code, message: detail.message ?? detail.code });
  }
  return reply.code(500).send({ error: 'internal_error' });
}

export async function registerReviewRoutes(app: FastifyInstance, dependencies: ServerDependencies) {
  app.post('/api/tasks/:taskId/review/approve', async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      return reply.send(await dependencies.reviewService.approve(params.data.taskId));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/api/tasks/:taskId/review/request-changes', async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    const body = feedbackSchema.safeParse(request.body);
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
      const result = await dependencies.reviewService.requestChanges(params.data.taskId, {
        feedback: body.data.feedback,
        ...(model ? { model } : {}),
      });
      return reply.code(201).send({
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
}
