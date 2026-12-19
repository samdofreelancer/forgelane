import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ServerDependencies } from '../../dependencies';
import { registerProjectRoutes } from './project.routes';

function setup() {
  const projects = {
    list: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockImplementation(async (input) => ({
      id: '11111111-1111-4111-8111-111111111111',
      ...input,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
    getById: vi.fn(),
    delete: vi.fn().mockResolvedValue('deleted'),
  };
  const dependencies = {
    projects,
    executionService: {
      listWorkspaces: vi.fn().mockResolvedValue([{ workspaceId: 'workspace-main' }]),
    },
  } as unknown as ServerDependencies;
  const app = Fastify();
  return registerProjectRoutes(app, dependencies).then(() => ({ app, projects, dependencies }));
}

describe('project routes', () => {
  it('requires a workspace and persists the selected registered workspace', async () => {
    const { app, projects } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'ForgeLane', workspaceId: 'workspace-main' },
    });

    expect(response.statusCode).toBe(201);
    expect(projects.create).toHaveBeenCalledWith({
      name: 'ForgeLane',
      workspaceId: 'workspace-main',
    });
    await app.close();
  });

  it('rejects projects without a workspace before writing to the database', async () => {
    const { app, projects } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Orphan project' },
    });

    expect(response.statusCode).toBe(400);
    expect(projects.create).not.toHaveBeenCalled();
    await app.close();
  });

  it('rejects a workspace that is not currently registered with Agent Host', async () => {
    const { app, projects } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Wrong workspace', workspaceId: 'missing-workspace' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'workspace_not_registered' });
    expect(projects.create).not.toHaveBeenCalled();
    await app.close();
  });

  it('deletes a project and returns no content', async () => {
    const { app, projects } = await setup();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/projects/11111111-1111-4111-8111-111111111111',
    });
    expect(response.statusCode).toBe(204);
    expect(projects.delete).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
    await app.close();
  });

  it('does not delete a project while an agent execution is active', async () => {
    const { app, projects } = await setup();
    projects.delete.mockResolvedValue('active_execution');
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/projects/11111111-1111-4111-8111-111111111111',
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'project_has_active_executions' });
    await app.close();
  });

  it('returns not found when deleting an unknown project', async () => {
    const { app, projects } = await setup();
    projects.delete.mockResolvedValue('not_found');
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/projects/11111111-1111-4111-8111-111111111111',
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});
