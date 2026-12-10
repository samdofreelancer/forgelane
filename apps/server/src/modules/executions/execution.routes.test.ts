import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ServerDependencies } from '../../dependencies';
import { AgentHostError } from '../../host/agent-host-client';
import { registerExecutionRoutes } from './execution.routes';

describe('execution routes', () => {
  it('returns an actionable conflict when a project workspace is no longer registered', async () => {
    const executionService = {
      listModelsForTask: vi
        .fn()
        .mockRejectedValue(
          new AgentHostError(404, 'workspace_not_found', 'Workspace not found'),
        ),
    };
    const app = Fastify();
    await registerExecutionRoutes(
      app,
      { executionService } as unknown as ServerDependencies,
    );

    const response = await app.inject({
      method: 'GET',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/models',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: 'workspace_not_connected',
      message: expect.stringContaining('no longer registered'),
    });
    await app.close();
  });
});
