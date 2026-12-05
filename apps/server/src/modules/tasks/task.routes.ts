import {
  createTaskSchema,
  projectParamsSchema,
  taskParamsSchema,
  taskSchema,
} from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';

function validationError(issues: unknown) {
  return { error: 'validation_error', details: issues };
}

export async function registerTaskRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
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
}
