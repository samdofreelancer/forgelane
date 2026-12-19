import { createProjectSchema, projectParamsSchema, projectSchema } from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';

function validationError(issues: unknown) {
  return { error: 'validation_error', details: issues };
}

export async function registerProjectRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  app.get('/api/projects', async (_request, reply) => {
    const projects = await dependencies.projects.list();
    return reply.send(projects.map((project) => projectSchema.parse(project)));
  });

  app.post('/api/projects', async (request, reply) => {
    const parsed = createProjectSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(validationError(parsed.error.issues));

    const workspaces = await dependencies.executionService.listWorkspaces();
    if (!workspaces.some((workspace) => workspace.workspaceId === parsed.data.workspaceId)) {
      return reply.code(409).send({
        error: 'workspace_not_registered',
        message: 'Select a workspace currently registered with Agent Host',
      });
    }

    const project = await dependencies.projects.create({
      name: parsed.data.name,
      workspaceId: parsed.data.workspaceId,
    });
    return reply.code(201).send(projectSchema.parse(project));
  });

  app.get('/api/projects/:projectId', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));

    const project = await dependencies.projects.getById(params.data.projectId);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    return reply.send(projectSchema.parse(project));
  });

  app.delete('/api/projects/:projectId', async (request, reply) => {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send(validationError(params.error.issues));
    const result = await dependencies.projects.delete(params.data.projectId);
    if (result === 'not_found') return reply.code(404).send({ error: 'project_not_found' });
    if (result === 'active_execution')
      return reply.code(409).send({
        error: 'project_has_active_executions',
        message: 'Stop all running agent executions in this project before deleting it.',
      });
    return reply.code(204).send();
  });
}
