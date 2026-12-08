// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../app/app-shell';
import { TaskDetailPage } from './task-detail-page';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/tasks/22222222-2222-4222-8222-222222222222' }),
  useRouterState: () => false,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('task detail workspace navigation', () => {
  it('provides a board shortcut, recent task links, and a collapsible sidebar', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const currentTaskId = '22222222-2222-4222-8222-222222222222';
    const recentTaskId = '33333333-3333-4333-8333-333333333333';
    const task = {
      id: currentTaskId,
      projectId,
      title: 'Current task',
      description: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    const recentTask = {
      ...task,
      id: recentTaskId,
      title: 'Recent review task',
      status: 'review',
      updatedAt: '2026-12-06T00:00:00.000Z',
    };
    const olderTasks = Array.from({ length: 7 }, (_, index) => ({
      ...task,
      id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      title: `Older task ${index + 1}`,
      status: index === 0 ? 'in_progress' : 'open',
      updatedAt: `2026-11-${String(index + 7).padStart(2, '0')}T00:00:00.000Z`,
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === `/api/tasks/${currentTaskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/projects/${projectId}/tasks`)
          return Promise.resolve(
            new Response(JSON.stringify([task, recentTask, ...olderTasks]), { status: 200 }),
          );
        if (url === `/api/tasks/${currentTaskId}/models`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={currentTaskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    const boardLink = await screen.findByRole('link', { name: 'Project board' });
    expect(boardLink.getAttribute('href')).toBe(`/projects/${projectId}/board`);
    const recentLink = await screen.findByRole('link', { name: /Recent review task/ });
    expect(recentLink.getAttribute('href')).toBe(`/tasks/${recentTaskId}`);
    expect(screen.getByRole('link', { name: /Current task/ }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: /Current task/ })).toBeTruthy();
    expect(
      screen.getByRole('navigation', { name: 'Recent tasks' }).querySelectorAll('a'),
    ).toHaveLength(6);
    expect(screen.getByRole('link', { name: /Older task 1/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Older task 7/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Older task 2/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.queryByText('Recent review task')).toBeNull();
    expect(screen.getByRole('link', { name: 'Project board' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(await screen.findByText('Recent review task')).toBeTruthy();
  });
});
