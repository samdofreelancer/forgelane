import { expect, test } from '@playwright/test';

test('projects list, Action Required and Settings remain usable across desktop and mobile', async ({
  page,
}) => {
  const projectRows = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'ForgeLane',
      workspaceId: 'workspace-main',
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'ForgeLane',
      workspaceId: 'workspace-main',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Payments',
      workspaceId: 'workspace-payments',
      createdAt: '2026-12-15T00:00:00.000Z',
      updatedAt: '2026-12-15T00:00:00.000Z',
    },
  ];
  const approvalId = '55555555-5555-4555-8555-555555555555';
  let pending = true;

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    if (path === '/api/auth/session') return json({ authenticated: true });
    if (path === '/api/projects' && method === 'GET') return json(projectRows);
    if (path === '/api/workspaces')
      return json([{ workspaceId: 'workspace-main' }, { workspaceId: 'workspace-payments' }]);
    if (path === '/api/action-required' && method === 'GET')
      return json(
        pending
          ? [
              {
                id: approvalId,
                sessionId: '66666666-6666-4666-8666-666666666666',
                sessionTitle: 'Implement permission flow',
                kind: 'permission',
                title: 'Run integration tests',
                payload: {
                  data: {
                    message: 'Execute the requested test command.',
                    resources: ['bun run test:integration'],
                  },
                },
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            ]
          : [],
      );
    if (path === `/api/approvals/${approvalId}/resolve` && method === 'POST') {
      pending = false;
      return json({ alreadyResolved: false });
    }
    return json({ error: `Unhandled E2E API request: ${method} ${path}` }, 500);
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projects');
  await expect(page.getByText('3 projects')).toBeVisible();
  await expect(page.getByText(/2 records share this name/).first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('payments');
  await expect(page.getByText('1 of 3 projects')).toBeVisible();
  await expect(page.getByText('Payments')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('');

  const trigger = page.getByRole('button', { name: 'Action Required, 1 pending' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Action Required' });
  await expect(dialog).toBeVisible();
  const desktopBounds = await dialog.boundingBox();
  if (!desktopBounds) throw new Error('Action Required popover has no desktop bounding box');
  expect(desktopBounds.width).toBeLessThanOrEqual(500);
  expect(desktopBounds.height).toBeLessThanOrEqual(820);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileBounds = await dialog.boundingBox();
  if (!mobileBounds) throw new Error('Action Required bottom sheet has no mobile bounding box');
  expect(mobileBounds.width).toBeLessThanOrEqual(390);
  expect(mobileBounds.x).toBeGreaterThanOrEqual(0);
  expect(mobileBounds.y + mobileBounds.height).toBeGreaterThanOrEqual(820);
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('Run integration tests')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Action Required, 0 pending' })).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('forgelane-theme')))
    .toBe('dark');
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('forgelane-theme')))
    .toBe('light');
});

test('standalone session keeps its composer available and renders tool activity collapsed', async ({
  page,
}) => {
  const sessionId = '66666666-6666-4666-8666-666666666666';
  let sentMessage: { text: string } | undefined;
  const task = {
    id: '22222222-2222-4222-8222-222222222222',
    projectId: '11111111-1111-4111-8111-111111111111',
    title: 'Session composer E2E',
    description: 'Exercise the standalone session composer.',
    checklist: [],
    labels: [],
    dueDate: null,
    status: 'in_progress',
    currentExecutionId: '33333333-3333-4333-8333-333333333333',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/auth/session') return json({ authenticated: true });
    if (path === `/api/sessions/${sessionId}`)
      return json({
        session: { id: sessionId, title: 'Session composer E2E', provider: 'opencode' },
        execution: { id: task.currentExecutionId, status: 'running' },
        task,
      });
    if (path === `/api/sessions/${sessionId}/approvals`) return json([]);
    if (path === '/api/action-required') return json([]);
    if (path === `/api/sessions/${sessionId}/events`) {
      const frames = [
        {
          id: 1,
          eventType: 'message.updated',
          createdAt: '2026-12-18T00:00:01.000Z',
          payload: { data: { info: { id: 'assistant-tool-turn', role: 'assistant' } } },
        },
        {
          id: 2,
          eventType: 'message.part.updated',
          createdAt: '2026-12-18T00:00:02.000Z',
          payload: {
            data: {
              info: { id: 'assistant-tool-turn', role: 'assistant' },
              part: {
                id: 'tool-part',
                messageID: 'assistant-tool-turn',
                type: 'tool',
                tool: 'Bash',
                state: {
                  status: 'Completed',
                  input: { command: 'bun run test' },
                  output: { result: 'All tests passed' },
                },
              },
            },
          },
        },
        {
          id: 3,
          eventType: 'session.execution.succeeded',
          createdAt: '2026-12-18T00:00:03.000Z',
          payload: { data: { sessionID: sessionId } },
        },
      ];
      const body = frames
        .map((frame) => `id: ${frame.id}\nevent: message\ndata: ${JSON.stringify(frame)}\n\n`)
        .join('');
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body });
    }
    if (path === `/api/sessions/${sessionId}/messages` && method === 'POST') {
      sentMessage = request.postDataJSON() as { text: string };
      return json({ messageId: 'user-message-1' }, 201);
    }
    return json({ error: `Unhandled E2E API request: ${method} ${path}` }, 500);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/sessions/${sessionId}`);
  await expect(page.getByRole('heading', { name: 'Session composer E2E' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(page.getByText(/Latest · Bash · Completed · bun run test/)).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'Completed · Ready for follow-up' }),
  ).toBeVisible();
  const toolGroup = page.locator('details.tool-activity-group');
  await expect(toolGroup).toBeVisible();
  await expect(toolGroup).not.toHaveAttribute('open', '');
  const composer = page.getByRole('textbox', { name: 'Message the agent' });
  await expect(composer).toBeVisible();
  await expect(composer).toBeEnabled();
  const composerBounds = await composer.boundingBox();
  if (!composerBounds) throw new Error('Session composer has no mobile bounding box');
  expect(composerBounds.x).toBeGreaterThanOrEqual(0);
  expect(composerBounds.x + composerBounds.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await composer.fill('Please run the focused tests again.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => sentMessage).toEqual({ text: 'Please run the focused tests again.' });
  await expect(composer).toHaveValue('');
});

test('task detail exposes an explicit missing-session state and mobile Task/AI pane switching', async ({
  page,
}) => {
  const taskId = '22222222-2222-4222-8222-222222222222';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const task = {
    id: taskId,
    projectId,
    title: 'Task without an active session',
    description: 'The task remains In Progress until a real execution is attached.',
    checklist: [],
    labels: [],
    dueDate: null,
    status: 'in_progress',
    currentExecutionId: null,
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
  let mutations = 0;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/auth/session') return json({ authenticated: true });
    if (path === `/api/tasks/${taskId}` && method === 'GET') return json(task);
    if (path === `/api/tasks/${taskId}/models`) return json([]);
    if (path === `/api/projects/${projectId}/tasks`) return json([task]);
    if (path === '/api/projects')
      return json([
        {
          id: projectId,
          name: 'ForgeLane',
          workspaceId: 'workspace-main',
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        },
      ]);
    if (path === '/api/workspaces') return json([{ workspaceId: 'workspace-main' }]);
    if (path === '/api/action-required') return json([]);
    if (method !== 'GET') mutations += 1;
    return json({ error: `Unexpected API request: ${method} ${path}` }, 500);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/tasks/${taskId}`);
  await expect(page.getByRole('heading', { name: task.title })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Task details' })).toHaveClass(/active/);
  await page.getByRole('button', { name: 'AI Agent', exact: true }).click();
  await expect(page.getByText('No active agent session.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'AI Agent', exact: true })).toHaveClass(/active/);
  await page.getByRole('button', { name: 'Task details' }).click();
  await expect(page.getByRole('button', { name: 'Task details' })).toHaveClass(/active/);
  await expect(page.getByLabel('New checklist item')).toBeVisible();
  expect(mutations).toBe(0);
});
