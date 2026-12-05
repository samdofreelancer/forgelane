import { expect, test } from '@playwright/test';

const projectId = '11111111-1111-4111-8111-111111111111';
const taskId = '22222222-2222-4222-8222-222222222222';
const sessionId = '44444444-4444-4444-8444-444444444444';
const approvalId = '55555555-5555-4555-8555-555555555555';

test('create task → start execution → chat → resolve permission → review → done', async ({
  page,
}) => {
  let taskStatus = 'open';
  let taskCreated = false;
  let approvalPending = true;
  let eventStreamSent = false;
  let messageSent = false;
  let startPayload: unknown;
  let messagePayload: unknown;
  const task = () => ({
    id: taskId,
    projectId,
    title: 'Implement authenticated API',
    description: 'Build the API and add tests',
    status: taskStatus,
    currentExecutionId: taskStatus === 'open' ? null : '33333333-3333-4333-8333-333333333333',
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  });

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/api/auth/session' && method === 'GET') return json({ authenticated: true });
    if (path === '/api/projects' && method === 'GET') {
      return json([
        {
          id: projectId,
          name: 'ForgeLane E2E',
          workspaceId: 'workspace-main',
          createdAt: task().createdAt,
          updatedAt: task().updatedAt,
        },
      ]);
    }
    if (path === `/api/projects/${projectId}` && method === 'GET') {
      return json({
        id: projectId,
        name: 'ForgeLane E2E',
        workspaceId: 'workspace-main',
        createdAt: task().createdAt,
        updatedAt: task().updatedAt,
      });
    }
    if (path === '/api/action-required' && method === 'GET') {
      return json(
        approvalPending
          ? [
              {
                id: approvalId,
                sessionId,
                sessionTitle: 'Implement authenticated API',
                kind: 'permission',
                title: 'bash',
                createdAt: '2026-12-05T00:00:00.000Z',
              },
            ]
          : [],
      );
    }
    if (path === `/api/projects/${projectId}/tasks` && method === 'GET') {
      return json(taskCreated ? [task()] : []);
    }
    if (path === `/api/projects/${projectId}/tasks` && method === 'POST') {
      taskCreated = true;
      return json(task(), 201);
    }
    if (path === `/api/tasks/${taskId}` && method === 'GET') return json(task());
    if (path === `/api/tasks/${taskId}/models` && method === 'GET') {
      return json([{ id: 'gpt-6', providerId: 'openai', name: 'GPT-6', enabled: true }]);
    }
    if (path === `/api/tasks/${taskId}/executions` && method === 'POST') {
      taskStatus = 'in_progress';
      startPayload = request.postDataJSON();
      return json(
        {
          execution: { id: '33333333-3333-4333-8333-333333333333', status: 'running' },
          session: { id: sessionId },
          task: task(),
          alreadyRunning: false,
        },
        201,
      );
    }
    if (path === `/api/sessions/${sessionId}` && method === 'GET') {
      return json({
        session: { id: sessionId, title: 'Implement authenticated API', provider: 'opencode' },
        execution: {
          id: '33333333-3333-4333-8333-333333333333',
          status: taskStatus === 'review' ? 'completed' : 'running',
        },
        task: task(),
      });
    }
    if (path === `/api/sessions/${sessionId}/approvals` && method === 'GET') {
      return json(
        approvalPending
          ? [
              {
                id: approvalId,
                kind: 'permission',
                title: 'bash',
                payload: { data: { permission: 'bash' } },
                createdAt: '2026-12-05T00:00:00.000Z',
              },
            ]
          : [],
      );
    }
    if (path === `/api/sessions/${sessionId}/messages` && method === 'POST') {
      messageSent = true;
      messagePayload = request.postDataJSON();
      return json({ messageId: 'follow-up-message' }, 202);
    }
    if (path === `/api/approvals/${approvalId}/resolve` && method === 'POST') {
      approvalPending = false;
      taskStatus = 'review';
      return json({ approval: { id: approvalId, status: 'approved' }, alreadyResolved: false });
    }
    if (path === `/api/tasks/${taskId}/review/approve` && method === 'POST') {
      taskStatus = 'done';
      return json(task());
    }
    if (path === `/api/sessions/${sessionId}/events`) {
      if (eventStreamSent) return route.fulfill({ status: 204 });
      eventStreamSent = true;
      const frames = [
        {
          id: 1,
          eventType: 'message.updated',
          createdAt: '2026-12-05T00:00:01.000Z',
          payload: { data: { info: { id: 'assistant-message', role: 'assistant' } } },
        },
        {
          id: 2,
          eventType: 'message.part.updated',
          createdAt: '2026-12-05T00:00:02.000Z',
          payload: {
            data: {
              info: { id: 'assistant-message', role: 'assistant' },
              part: {
                id: 'assistant-part',
                messageID: 'assistant-message',
                type: 'text',
                text: 'Implementation is ready for review.',
              },
            },
          },
        },
      ];
      const body = frames
        .map((event) => `id: ${event.id}\nevent: message\ndata: ${JSON.stringify(event)}\n\n`)
        .join('');
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body });
    }
    return json({ error: `Unhandled E2E API request: ${method} ${path}` }, 500);
  });

  await page.goto(`/projects/${projectId}/board`);
  await page.getByRole('button', { name: /new task/i }).click();
  await page.getByLabel(/task title/i).fill('Implement authenticated API');
  await page.getByLabel(/description/i).fill('Build the API and add tests');
  await page.getByRole('button', { name: /create task/i }).click();
  await page.getByRole('link', { name: /Implement authenticated API Build the API/ }).click();

  await expect(page.getByRole('heading', { name: 'Implement authenticated API' })).toBeVisible();
  await page.getByRole('combobox').selectOption('openai/gpt-6');
  await page.getByRole('button', { name: /start session/i }).click();
  await expect
    .poll(() => startPayload)
    .toEqual({ model: { providerId: 'openai', modelId: 'gpt-6' } });
  await expect(page.getByText('Implementation is ready for review.')).toBeVisible();
  await page.getByRole('combobox').selectOption('openai/gpt-6');
  await page.getByPlaceholder('Message the agent…').fill('Please add an integration test');
  await page.getByRole('button', { name: /^send$/i }).click();
  await expect.poll(() => messageSent).toBe(true);
  await expect
    .poll(() => messagePayload)
    .toEqual({
      text: 'Please add an integration test',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });

  await page.getByRole('button', { name: /action required, 1 pending/i }).click();
  await expect(
    page.getByRole('link', { name: /Implement authenticated API Permission/ }),
  ).toHaveAttribute('href', `/sessions/${sessionId}`);
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('Permission required')).toHaveCount(0);

  await page
    .getByRole('link', { name: /Implement authenticated API/ })
    .first()
    .click();
  await expect(page.getByText(/TASK DETAIL · REVIEW/)).toBeVisible();
  await page.getByRole('button', { name: /approve · done/i }).click();
  await expect(page.getByText(/TASK DETAIL · DONE/)).toBeVisible();
});
