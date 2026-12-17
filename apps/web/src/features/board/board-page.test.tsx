// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
        if (url.includes('/api/projects/') && url.endsWith('/labels'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.includes('/api/projects/') && url.endsWith('/tasks'))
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
        if (url.includes('/api/projects/') && url.endsWith('/labels'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.includes('/api/projects/') && url.endsWith('/tasks'))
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
    const card = screen.getByRole('button', { name: `Open task ${longTitle}` });
    expect(card).toBeTruthy();
    fireEvent.click(card);
    expect(
      (await screen.findByRole('link', { name: /open task workspace/i })).getAttribute('href'),
    ).toBe('/tasks/44444444-4444-4444-8444-444444444444');
  });

  it('renders card labels, due-date state and checklist progress and filters visible lane counts', async () => {
    const label = {
      id: '55555555-5555-4555-8555-555555555555',
      projectId: '11111111-1111-4111-8111-111111111111',
      name: 'Bug',
      color: '#d94b4b',
    };
    const today = new Date();
    today.setDate(today.getDate() + 2);
    const dueDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const task = {
      id: '66666666-6666-4666-8666-666666666666',
      projectId: label.projectId,
      title: 'Fix search regression',
      description: 'Search result count',
      checklist: [
        { id: '77777777-7777-4777-8777-777777777777', text: 'Write test', completed: true },
        { id: '88888888-8888-4888-8888-888888888888', text: 'Verify UI', completed: false },
      ],
      labels: [label],
      dueDate,
      status: 'open',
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
        if (url.endsWith('/labels'))
          return Promise.resolve(new Response(JSON.stringify([label]), { status: 200 }));
        if (url.endsWith('/tasks'))
          return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
        if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={label.projectId} />
      </QueryClientProvider>,
    );

    expect(await screen.findAllByText('Bug')).toHaveLength(2);
    expect(screen.getByText('1/2')).toBeTruthy();
    expect(screen.getAllByText('Due soon')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'no match' } });
    expect(screen.getByText('0 cards')).toBeTruthy();
    expect(screen.getByText('No matching tasks')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('button', { name: /Open task Fix search regression/ })).toBeTruthy();
  });
});
