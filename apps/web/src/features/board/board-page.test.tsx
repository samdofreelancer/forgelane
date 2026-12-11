// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardPage } from './board-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('kanban board', () => {
  it('renders persisted tasks in the correct lifecycle columns without drag-to-start controls', async () => {
    const tasks = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        projectId: '11111111-1111-4111-8111-111111111111',
        title: 'Create API',
        description: null,
        status: 'open',
        currentExecutionId: null,
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        projectId: '11111111-1111-4111-8111-111111111111',
        title: 'Review UI',
        description: null,
        status: 'review',
        currentExecutionId: null,
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/action-required'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.includes('/api/projects/'))
          return Promise.resolve(new Response(JSON.stringify(tasks), { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId="11111111-1111-4111-8111-111111111111" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Create API')).toBeTruthy();
    expect(screen.getByText('Review UI')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Open' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Review' })).toBeTruthy();
    expect(screen.queryByText(/drag/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /start session/i })).toBeNull();
  });

  it('keeps all workflow columns and renders long task content as contained card content', async () => {
    const longTitle = `Investigate ${'very-long-task-title-'.repeat(12)}`;
    const longDescription = `Callback endpoint https://${'example-'.repeat(18)}.com/hooks/agent?${'token=value&'.repeat(12)}`;
    const task = {
      id: '44444444-4444-4444-8444-444444444444',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: longTitle,
      description: longDescription,
      status: 'monitoring',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/action-required'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.includes('/api/projects/'))
          return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
        if (url.includes('/api/projects'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId="11111111-1111-4111-8111-111111111111" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(longTitle)).toBeTruthy();
    expect(screen.getByText(longDescription)).toBeTruthy();
    expect(screen.getByText('#44444444')).toBeTruthy();
    for (const status of ['Open', 'In Progress', 'Review', 'Monitoring', 'Done']) {
      expect(screen.getByRole('heading', { name: status })).toBeTruthy();
    }
    expect(screen.getByRole('link', { name: new RegExp(longTitle) }).getAttribute('href')).toBe(
      '/tasks/44444444-4444-4444-8444-444444444444',
    );
  });
});
