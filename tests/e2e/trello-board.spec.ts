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
  let createdTask: typeof task | null = null;
  let createConfirmed = false;
  let createRequests = 0;
  let taskUpdates = 0;
  const overflowTasks = Array.from({ length: 14 }, (_, index) => ({
    ...task,
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index + 1).padStart(12, '0')}`,
    title: `Overflow lane task ${index + 1}`,
  }));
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
    if (path === `/api/projects/${projectId}/tasks` && method === 'GET')
      return json([task, ...overflowTasks, ...(createdTask ? [createdTask] : [])]);
    if (path === `/api/projects/${projectId}/tasks` && method === 'POST') {
      createRequests += 1;
      const body = request.postDataJSON() as { title: string; description?: string };
      createdTask = {
        ...task,
        id: '99999999-9999-4999-8999-999999999999',
        title: body.title,
        description: body.description ?? null,
        checklist: [],
        labels: [],
        dueDate: null,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      createConfirmed = true;
      return json(createdTask, 201);
    }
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
      taskUpdates += 1;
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

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projects/${projectId}/board`);
  await expect(
    page.getByRole('button', { name: /Open task Implement board metadata/ }),
  ).toBeVisible();

  await page.getByRole('button', { name: /New task/i }).click();
  const createDialog = page.getByRole('dialog', { name: 'Create task' });
  await expect(createDialog).toBeVisible();
  const createBackdrop = page.locator('.task-create-backdrop');
  expect(await createBackdrop.evaluate((element) => element.parentElement === document.body)).toBe(
    true,
  );
  expect(
    await createBackdrop.evaluate((element) => Number(getComputedStyle(element).zIndex)),
  ).toBeGreaterThan(25);
  const lightBackdrop = await createBackdrop.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  const lightSurface = await createDialog.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(lightBackdrop).not.toBe('rgba(0, 0, 0, 0)');
  expect(lightSurface).not.toBe(lightBackdrop);
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  const darkBackdrop = await createBackdrop.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  const darkSurface = await createDialog.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(darkBackdrop).not.toBe(lightBackdrop);
  expect(darkSurface).not.toBe(lightSurface);
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
  });
  await page.getByLabel('Task title').fill('Created through board dialog');
  await page.getByLabel('Description').fill('Server-confirmed create flow');
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.locator('.success-banner')).toContainText('created in Open');
  await expect(
    page.getByRole('button', { name: /Open task Created through board dialog/ }),
  ).toBeVisible();
  expect(createConfirmed).toBe(true);

  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('dialog', { name: 'Create task' })).toBeVisible();
  await page.locator('.task-create-backdrop').click({ position: { x: 4, y: 4 } });
  await expect(page.getByRole('dialog', { name: 'Create task' })).toBeHidden();
  await expect(page.locator('.task-create-backdrop')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('dialog', { name: 'Create task' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Create task' })).toBeHidden();
  await expect(page.locator('.task-create-backdrop')).toHaveCount(0);
  expect(createRequests).toBe(1);

  const labelsSummary = page
    .getByRole('region', { name: 'Board filters' })
    .locator('summary')
    .filter({ hasText: 'Labels' });
  await labelsSummary.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Filter by labels')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Filter by labels')).toBeHidden();
  await expect(labelsSummary).toBeFocused();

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
  const updatedCardShell = updatedCard.locator('xpath=..');
  await expect(updatedCard).toBeVisible();
  await expect(updatedCard.getByText('Bug', { exact: true })).toBeVisible();
  await expect(updatedCard.getByText('1/2 checklist')).toBeVisible();
  await expect(updatedCardShell.locator('.task-card-due-label')).toBeVisible();
  await expect(updatedCardShell.locator('.task-card-due-label')).toHaveAttribute(
    'title',
    /^Due soon ·/,
  );

  await page.getByLabel('Search tasks').fill('persisted board');
  await expect(page.getByText('1 card')).toBeVisible();
  await page.getByLabel('Filter by due date').selectOption('soon');
  await page.getByRole('region', { name: 'Board filters' }).locator('summary').click();
  await page.getByRole('region', { name: 'Board filters' }).getByLabel('Bug').check();
  await expect(
    page.getByRole('button', { name: /Open task Implement persisted board metadata/ }),
  ).toBeVisible();
  await page.locator('.board-active-filters').getByRole('button', { name: /Bug/ }).click();
  await expect(
    page.locator('.board-active-filters').getByRole('button', { name: /Bug/ }),
  ).toHaveCount(0);
  await page.getByRole('region', { name: 'Board filters' }).locator('summary').click();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  await page.getByLabel('Sort Open tasks').selectOption('title');
  await expect(page.locator('.kanban-column-open .task-list .task-card').first()).toContainText(
    'Created through board dialog',
  );
  await page.getByLabel('Sort Open tasks').selectOption('default');
  expect(taskUpdates).toBe(1);

  await page.reload();
  await expect(
    page.getByRole('button', { name: /Open task Created through board dialog/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Open task Implement persisted board metadata/ }),
  ).toBeVisible();
  const reloadedCard = page.getByRole('button', {
    name: /Open task Implement persisted board metadata/,
  });
  await expect(reloadedCard.locator('.task-card-title')).toBeVisible();
  await expect(reloadedCard.locator('xpath=..').locator('.task-card-due-label')).toHaveAttribute(
    'title',
    /^Due soon ·/,
  );
  const desktopBoardOverflow = await page
    .locator('.kanban-board')
    .evaluate((board) => board.scrollWidth > board.clientWidth);
  expect(desktopBoardOverflow).toBe(false);
  await expect(page.getByText('Scroll horizontally to see all five lanes.')).toHaveCount(0);
  await expect(page.locator('.kanban-board-wrap')).not.toHaveClass(/can-scroll-right/);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  expect(
    await page.locator('.kanban-board').evaluate((board) => board.scrollWidth <= board.clientWidth),
  ).toBe(true);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  expect(
    await page.locator('.kanban-board').evaluate((board) => board.scrollWidth <= board.clientWidth),
  ).toBe(true);

  const doneLaneBottomPadding = await page
    .locator('.kanban-column-done .task-list')
    .evaluate((list) => getComputedStyle(list).paddingBottom);
  expect(doneLaneBottomPadding).toBe('24px');

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByText('Scroll horizontally to see all five lanes.')).toBeVisible();
  const tabletBoardOverflow = await page
    .locator('.kanban-board')
    .evaluate((board) => board.scrollWidth > board.clientWidth);
  expect(tabletBoardOverflow).toBe(true);
  await expect(page.locator('.kanban-board-wrap')).toHaveClass(/can-scroll-right/);
  await page.locator('.kanban-board').evaluate((board) => {
    board.scrollLeft = board.scrollWidth;
    board.dispatchEvent(new Event('scroll'));
  });
  await expect(page.locator('.kanban-board-wrap')).not.toHaveClass(/can-scroll-right/);
  const tabletColumnWidth = await page
    .locator('.kanban-column-open')
    .evaluate((column) => column.getBoundingClientRect().width);
  expect(tabletColumnWidth).toBeGreaterThanOrEqual(200);
  const tabletHeaderDoesNotOverlap = await page
    .locator('.kanban-column-open .column-heading')
    .evaluate((header) => {
      const title = header.querySelector('h2')?.getBoundingClientRect();
      const sort = header.querySelector('.column-sort-label')?.getBoundingClientRect();
      return Boolean(title && sort && title.right <= sort.left);
    });
  expect(tabletHeaderDoesNotOverlap).toBe(true);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  expect(
    await page.locator('.kanban-board').evaluate((board) => board.scrollWidth > board.clientWidth),
  ).toBe(true);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Scroll horizontally to see all five lanes.')).toBeVisible();
  const mobileBoardOverflow = await page
    .locator('.kanban-board')
    .evaluate((board) => board.scrollWidth > board.clientWidth);
  expect(mobileBoardOverflow).toBe(true);
  const mobileColumnWidth = await page
    .locator('.kanban-column-open')
    .evaluate((column) => column.getBoundingClientRect().width);
  expect(mobileColumnWidth).toBeGreaterThanOrEqual(200);

  await updatedCard.click();
  const mobileDrawer = page.getByRole('dialog', { name: 'Edit card' });
  await expect(mobileDrawer).toBeVisible();
  const drawerWidth = await mobileDrawer.evaluate((drawer) => drawer.getBoundingClientRect().width);
  expect(drawerWidth).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(mobileDrawer).toBeHidden();

  await page.getByRole('button', { name: /Open task Implement persisted board metadata/ }).click();
  await page.getByRole('link', { name: /Open task workspace/ }).click();
  await page.getByRole('button', { name: 'AI Agent' }).click();
  await expect(page.getByRole('button', { name: /Start session/i })).toBeVisible();
  expect(executionStarts).toBe(0);
});
