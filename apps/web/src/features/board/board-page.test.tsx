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
});
