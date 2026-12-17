import { expect, test } from '@playwright/test';

const projectId = '11111111-1111-4111-8111-111111111111';
const taskId = '22222222-2222-4222-8222-222222222222';
const labelId = '33333333-3333-4333-8333-333333333333';
const dueSoon = (() => {
  const date = new Date();
  date.setDate(date.getDate() + 3);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
})();

test('Trello-inspired board persists card metadata, filters results and keeps execution explicit', async ({
  page,
}) => {
  let labels: Array<{ id: string; projectId: string; name: string; color: string }> = [];
  let task: {
    id: string;
    projectId: string;
    title: string;
    description: string | null;
    checklist: Array<{ id: string; text: string; completed: boolean }>;
    labels: typeof labels;
    dueDate: string | null;
    status: string;
    currentExecutionId: string | null;
    createdAt: string;
    updatedAt: string;
  } = {
    id: taskId,
    projectId,
    title: 'Implement board metadata',
    description: 'Persist labels and due dates',
    checklist: [
      { id: '44444444-4444-4444-8444-444444444444', text: 'Add tests', completed: false },
    ],
    labels: [] as typeof labels,
    dueDate: null as string | null,
    status: 'open',
    currentExecutionId: null,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  };
  let executionStarts = 0;

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/api/auth/session' && method === 'GET') return json({ authenticated: true });
    if (path === '/api/projects' && method === 'GET')
      return json([
        {
          id: projectId,
          name: 'ForgeLane board E2E',
          workspaceId: 'workspace-main',
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        },
      ]);
    if (path === `/api/projects/${projectId}/tasks` && method === 'GET') return json([task]);
    if (path === `/api/projects/${projectId}/labels` && method === 'GET') return json(labels);
    if (path === `/api/projects/${projectId}/labels` && method === 'POST') {
      const body = request.postDataJSON() as { name: string; color: string };
      const label = { id: labelId, projectId, ...body };
      labels = [...labels, label];
      return json(label, 201);
    }
    if (path === `/api/projects/${projectId}/labels/${labelId}` && method === 'PATCH') {
      const body = request.postDataJSON() as Partial<(typeof labels)[number]>;
      labels = labels.map((label) => (label.id === labelId ? { ...label, ...body } : label));
      task = {
        ...task,
        labels: task.labels.map((label) => (label.id === labelId ? { ...label, ...body } : label)),
      };
      return json(labels[0]);
    }
    if (path === `/api/projects/${projectId}/labels/${labelId}` && method === 'DELETE') {
      labels = labels.filter((label) => label.id !== labelId);
      task = { ...task, labels: task.labels.filter((label) => label.id !== labelId) };
      return route.fulfill({ status: 204 });
    }
    if (path === `/api/tasks/${taskId}` && method === 'GET') return json(task);
    if (path === `/api/tasks/${taskId}` && method === 'PATCH') {
      const body = request.postDataJSON() as {
        title?: string;
        description?: string | null;
        checklist?: typeof task.checklist;
        dueDate?: string | null;
        labelIds?: string[];
      };
      task = {
        ...task,
        ...body,
        labels:
          body.labelIds === undefined
            ? task.labels
            : labels.filter((label) => body.labelIds?.includes(label.id)),
        updatedAt: new Date().toISOString(),
      };
      return json(task);
    }
    if (path === `/api/tasks/${taskId}/models` && method === 'GET')
      return json([{ id: 'gpt-6', providerId: 'openai', name: 'GPT-6', enabled: true }]);
    if (path === `/api/tasks/${taskId}/session` && method === 'GET') return json(null);
    if (path === '/api/action-required' && method === 'GET') return json([]);
    if (path === '/api/workspaces' && method === 'GET')
      return json([{ workspaceId: 'workspace-main' }]);
    if (path === `/api/tasks/${taskId}/executions` && method === 'POST') {
      executionStarts += 1;
      return json(
        { session: { id: '55555555-5555-4555-8555-555555555555' }, alreadyRunning: false },
        201,
      );
    }
    return json({ error: `Unhandled E2E API request: ${method} ${path}` }, 500);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/projects/${projectId}/board`);
  await expect(
    page.getByRole('button', { name: /Open task Implement board metadata/ }),
  ).toBeVisible();

  await page
    .getByRole('region', { name: 'Board filters' })
    .locator('summary')
    .filter({ hasText: 'Labels' })
    .click();
  await page.getByRole('button', { name: 'Manage labels' }).click();
  await page.getByRole('textbox', { name: 'New label' }).fill('Bug');
  await page.getByRole('button', { name: 'Add label' }).click();
  await page.getByRole('button', { name: 'Close label manager' }).click();

  await page.getByRole('button', { name: /Open task Implement board metadata/ }).click();
  await page.getByLabel('Title').fill('Implement persisted board metadata');
  await page.getByLabel('Due date', { exact: true }).fill(dueSoon);
  await page.getByRole('dialog').getByLabel('Bug').check();
  await page.getByLabel('New checklist item').fill('Verify filtering');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Add tests' }).check();
  await page.getByRole('button', { name: /Save/ }).click();

  const updatedCard = page.getByRole('button', {
    name: /Open task Implement persisted board metadata/,
  });
  await expect(updatedCard).toBeVisible();
  await expect(updatedCard.getByText('Bug', { exact: true })).toBeVisible();
  await expect(updatedCard.getByText('1/2')).toBeVisible();
  await expect(updatedCard.getByText('Due soon')).toBeVisible();

  await page.getByLabel('Search tasks').fill('persisted board');
  await expect(page.getByText('1 card')).toBeVisible();
  await page.getByLabel('Filter by due date').selectOption('soon');
  await page.getByRole('region', { name: 'Board filters' }).locator('summary').click();
  await page.getByRole('region', { name: 'Board filters' }).getByLabel('Bug').check();
  await expect(
    page.getByRole('button', { name: /Open task Implement persisted board metadata/ }),
  ).toBeVisible();
  await page.getByRole('region', { name: 'Board filters' }).locator('summary').click();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  await page.reload();
  await expect(
    page.getByRole('button', { name: /Open task Implement persisted board metadata/ }),
  ).toBeVisible();
  const boardOverflow = await page
    .locator('.kanban-board')
    .evaluate((board) => board.scrollWidth > board.clientWidth);
  expect(boardOverflow).toBe(true);

  await page.getByRole('button', { name: /Open task Implement persisted board metadata/ }).click();
  await page.getByRole('link', { name: /Open task workspace/ }).click();
  await page.getByRole('button', { name: 'AI Agent' }).click();
  await expect(page.getByRole('button', { name: /Start session/i })).toBeVisible();
  expect(executionStarts).toBe(0);
});
