import {
  createTaskSchema,
  projectParamsSchema,
  taskParamsSchema,
  taskSchema,
  updateTaskSchema,
} from '@forgelane/contracts';
import { TaskLabelScopeError } from '@forgelane/database';
import { transitionTask } from '@forgelane/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerDependencies } from '../../dependencies';

function validationError(issues: unknown) {
  return { error: 'validation_error', details: issues };
}

export async function registerTaskRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.post('/api/tasks/:taskId/transitions', async (request, reply) => {
    const params = taskParamsSchema.safeParse(request.params);
    const body = z
      .discriminatedUnion('command', [
        z.object({ command: z.literal('reopen_task') }).strict(),
        z
          .object({
            command: z.literal('manual_move'),
            targetStatus: z.enum(['open', 'in_progress', 'review', 'monitoring', 'done']),
          })
          .strict(),
      ])
      .safeParse(request.body);
    if (!params.success || !body.success)
      return reply.code(400).send({ error: 'validation_error' });
    const task = await dependencies.tasks.getById(params.data.taskId);
    if (!task) return reply.code(404).send({ error: 'task_not_found' });
    const result = transitionTask(
      task,
      body.data.command === 'manual_move'
        ? { type: 'manual_move', targetStatus: body.data.targetStatus }
        : { type: 'reopen_task' },
    );
    if (!result.ok)
      return reply.code(409).send({ error: 'invalid_transition', message: result.error.message });
    return reply.send(taskSchema.parse(await dependencies.tasks.save(result.value)));
  });

  app.post('/api/projects/:projectId/tasks', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));

    const body = createTaskSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(validationError(body.error.issues));

    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });

    const task = await dependencies.tasks.create({
      projectId: project.id,
      title: body.data.title,
      ...(body.data.description === undefined ? {} : { description: body.data.description }),
    });
    return reply.code(201).send(taskSchema.parse(task));
  });

  app.get('/api/projects/:projectId/tasks', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));

    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });

    const tasks = await dependencies.tasks.listByProject(project.id);
    return reply.send(tasks.map((task) => taskSchema.parse(task)));
  });

  app.get('/api/tasks/:taskId', async (request, reply) => {
    const params = taskParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));

    const task = await dependencies.tasks.getById(params.data.taskId);
    if (!task) return reply.code(404).send({ error: 'task_not_found' });
    return reply.send(taskSchema.parse(task));
  });

  app.patch('/api/tasks/:taskId', async (request, reply) => {
    const params = taskParamsSchema.safeParse(request.params);
    const body = updateTaskSchema.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({
        error: 'validation_error',
        details: [
          ...(params.success ? [] : params.error.issues),
          ...(body.success ? [] : body.error.issues),
        ],
      });
    }
    let updated: Awaited<ReturnType<ServerDependencies['tasks']['updateContent']>>;
    try {
      updated = await dependencies.tasks.updateContent(params.data.taskId, {
        ...(body.data.title === undefined ? {} : { title: body.data.title }),
        ...(body.data.description === undefined ? {} : { description: body.data.description }),
        ...(body.data.checklist === undefined ? {} : { checklist: body.data.checklist }),
        ...(body.data.dueDate === undefined ? {} : { dueDate: body.data.dueDate }),
        ...(body.data.labelIds === undefined ? {} : { labelIds: body.data.labelIds }),
      });
    } catch (error) {
      if (error instanceof TaskLabelScopeError)
        return reply.code(400).send({ error: 'invalid_task_labels' });
      throw error;
    }
    if (!updated) return reply.code(404).send({ error: 'task_not_found' });
    return reply.send(taskSchema.parse(updated));
  });
}
