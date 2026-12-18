import {
  createProjectLabelSchema,
  projectLabelSchema,
  projectParamsSchema,
  updateProjectLabelSchema,
} from '@forgelane/contracts';
import { ProjectLabelConflictError } from '@forgelane/database';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';

function validationError(issues: unknown) {
  return { error: 'validation_error', details: issues };
}

export async function registerProjectLabelRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
) {
  app.get('/api/projects/:projectId/labels', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));
    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    return reply.send(
      (await dependencies.labels.listByProject(project.id)).map((label) =>
        projectLabelSchema.parse(label),
      ),
    );
  });

  app.post('/api/projects/:projectId/labels', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    const body = createProjectLabelSchema.safeParse(request.body);
    if (!params.success || !body.success)
      return reply
        .code(400)
        .send(
          validationError([
            ...(params.success ? [] : params.error.issues),
            ...(body.success ? [] : body.error.issues),
          ]),
        );
    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    try {
      const label = await dependencies.labels.create({ projectId: project.id, ...body.data });
      return reply.code(201).send(projectLabelSchema.parse(label));
    } catch (error) {
      if (error instanceof ProjectLabelConflictError)
        return reply.code(409).send({ error: 'label_name_conflict' });
      throw error;
    }
  });

  app.patch('/api/projects/:projectId/labels/:labelId', async (request, reply) => {
    const params = projectParamsSchema
      .extend({ labelId: projectParamsSchema.shape.projectId })
      .safeParse(request.params);
    const body = updateProjectLabelSchema.safeParse(request.body);
    if (!params.success || !body.success)
      return reply
        .code(400)
        .send(
          validationError([
            ...(params.success ? [] : params.error.issues),
            ...(body.success ? [] : body.error.issues),
          ]),
        );
    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    try {
      const label = await dependencies.labels.update(project.id, params.data.labelId, {
        ...(body.data.name === undefined ? {} : { name: body.data.name }),
        ...(body.data.color === undefined ? {} : { color: body.data.color }),
      });
      if (!label) return reply.code(404).send({ error: 'label_not_found' });
      return reply.send(projectLabelSchema.parse(label));
    } catch (error) {
      if (error instanceof ProjectLabelConflictError)
        return reply.code(409).send({ error: 'label_name_conflict' });
      throw error;
    }
  });

  app.delete('/api/projects/:projectId/labels/:labelId', async (request, reply) => {
    const params = projectParamsSchema
      .extend({ labelId: projectParamsSchema.shape.projectId })
      .safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));
    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    if (!(await dependencies.labels.delete(project.id, params.data.labelId)))
      return reply.code(404).send({ error: 'label_not_found' });
    return reply.code(204).send();
  });
}
