import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerDependencies } from '../../dependencies';
import { ApprovalServiceError } from './approval.service';

const sessionParams = z.object({ sessionId: z.string().uuid() });
const approvalParams = z.object({ approvalId: z.string().uuid() });
const resolutionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('permission'),
      decision: z.enum(['once', 'always', 'reject']),
      message: z.string().max(10_000).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('decision'),
      answer: z.record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
      ),
    })
    .strict(),
]);

function handleError(
  reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof ApprovalServiceError)
    return reply.code(error.status).send({ error: error.code, message: error.message });
  return reply.code(502).send({ error: 'approval_resolution_failed' });
}

export async function registerApprovalRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
) {
  app.get('/api/action-required', async (_request, reply) => {
    try {
      return reply.send(await dependencies.approvalService.listPending());
    } catch (error) {
      return handleError(reply, error);
    }
  });

  app.get('/api/sessions/:sessionId/approvals', async (request, reply) => {
    const params = sessionParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: 'validation_error', details: params.error.issues });
    try {
      const approvals = await dependencies.approvalService.listPendingBySession(
        params.data.sessionId,
      );
      return reply.send(
        approvals.map((approval) => ({
          id: approval.id,
          kind: approval.kind,
          title: approval.title,
          payload: approval.payload,
          createdAt: approval.createdAt,
        })),
      );
    } catch (error) {
      return handleError(reply, error);
    }
  });

  app.post('/api/approvals/:approvalId/resolve', async (request, reply) => {
    const params = approvalParams.safeParse(request.params);
    const body = resolutionSchema.safeParse(request.body);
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
      const result = await dependencies.approvalService.resolve(params.data.approvalId, body.data);
      return reply.send({
        approval: {
          id: result.approval.id,
          status: result.approval.status,
          resolvedAt: result.approval.resolvedAt,
        },
        alreadyResolved: result.alreadyResolved,
      });
    } catch (error) {
      return handleError(reply, error);
    }
  });
}
