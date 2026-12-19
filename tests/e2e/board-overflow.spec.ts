import { expect, test } from '@playwright/test';

const projectId = '11111111-1111-4111-8111-111111111111';
const statuses = ['open', 'in_progress', 'review', 'monitoring', 'done'] as const;
const tasks = statuses.map((status, index) => ({
  id: `22222222-2222-4222-8222-${String(index + 1).padStart(12, '0')}`,
  projectId,
  title: `${status} overflow fixture`,
  description: null,
  checklist: [],
  labels: [],
  dueDate: null,
  status,
  currentExecutionId: null,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
}));

test('board overflow hint and edge fade follow actual dimensions across viewport and sidebar changes', async ({
  page,
}) => {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

    if (pathname === '/api/auth/session' && method === 'GET') return json({ authenticated: true });
    if (pathname === '/api/projects' && method === 'GET')
      return json([
        {
          id: projectId,
          name: 'Board overflow E2E',
          workspaceId: 'workspace-main',
          createdAt: tasks[0]?.createdAt,
          updatedAt: tasks[0]?.updatedAt,
        },
      ]);
    if (pathname === `/api/projects/${projectId}/tasks` && method === 'GET') return json(tasks);
    if (pathname === `/api/projects/${projectId}/labels` && method === 'GET') return json([]);
    if (pathname === '/api/action-required' && method === 'GET') return json([]);
    if (pathname === '/api/workspaces' && method === 'GET')
      return json([{ workspaceId: 'workspace-main' }]);
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: `Unhandled E2E API request: ${method} ${pathname}` }),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projects/${projectId}/board`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Board overflow E2E' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();

  const board = page.locator('.kanban-board');
  const hint = page.getByText('Scroll horizontally to see all five lanes.');
  const wrapper = page.locator('.kanban-board-wrap');
  await expect
    .poll(() => board.evaluate((element) => element.scrollWidth > element.clientWidth))
    .toBe(false);
  await expect(hint).toHaveCount(0);
  await expect(wrapper).not.toHaveClass(/can-scroll-right/);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(hint).toBeVisible();
  expect(await board.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(wrapper).toHaveClass(/can-scroll-right/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await board.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    element.dispatchEvent(new Event('scroll'));
  });
  const doneLaneVisible = await board.evaluate((element) => {
    const doneLane = element.querySelector('.kanban-column-done');
    return Boolean(
      doneLane &&
        doneLane.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1,
    );
  });
  expect(doneLaneVisible).toBe(true);
  await expect(wrapper).not.toHaveClass(/can-scroll-right/);

  await board.evaluate((element) => {
    element.scrollLeft = 0;
    element.dispatchEvent(new Event('scroll'));
  });
  for (const viewport of [
    { width: 900, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(hint).toBeVisible();
    expect(await board.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await expect(wrapper).toHaveClass(/can-scroll-right/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(hint).toHaveCount(0);
  await expect(wrapper).not.toHaveClass(/can-scroll-right/);

  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(hint).toHaveCount(0);
  await expect(wrapper).not.toHaveClass(/can-scroll-right/);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(hint).toHaveCount(0);
});
