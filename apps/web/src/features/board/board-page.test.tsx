// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../lib/api-client';
import { BoardPage } from './board-page';

const navigateMock = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigateMock }));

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
    const startAction = screen.getByRole('button', { name: 'Start session for Create API' });
    const workspaceAction = screen.getByRole('link', { name: 'Open workspace AI' });
    expect(startAction.classList.contains('task-card-footer-action')).toBe(true);
    expect(workspaceAction.classList.contains('task-card-footer-action')).toBe(true);
    expect(screen.getAllByText('+ Due date')).toHaveLength(2);
    expect(
      screen.getAllByText('+ Due date')[0]?.closest('label')?.classList.contains('due-unset'),
    ).toBe(true);
    expect(screen.queryByText('Scroll horizontally to see all five lanes.')).toBeNull();

    const board = screen.getByRole('region', { name: 'Project task board' });
    Object.defineProperties(board, {
      scrollWidth: { configurable: true, writable: true, value: 500 },
      clientWidth: { configurable: true, value: 500 },
      scrollLeft: { configurable: true, writable: true, value: 0 },
    });
    fireEvent(window, new Event('resize'));
    expect(screen.queryByText('Scroll horizontally to see all five lanes.')).toBeNull();

    Object.defineProperty(board, 'scrollWidth', {
      configurable: true,
      writable: true,
      value: 1400,
    });
    fireEvent(window, new Event('resize'));
    await waitFor(() =>
      expect(screen.getByText('Scroll horizontally to see all five lanes.')).toBeTruthy(),
    );
    fireEvent.scroll(board);
    expect(board.parentElement?.classList.contains('can-scroll-right')).toBe(true);
    Object.defineProperty(board, 'scrollLeft', { configurable: true, writable: true, value: 900 });
    fireEvent.scroll(board);
    expect(board.parentElement?.classList.contains('can-scroll-right')).toBe(false);
    expect(screen.getByText('Scroll horizontally to see all five lanes.')).toBeTruthy();

    Object.defineProperty(board, 'scrollWidth', { configurable: true, writable: true, value: 500 });
    fireEvent(window, new Event('resize'));
    await waitFor(() =>
      expect(screen.queryByText('Scroll horizontally to see all five lanes.')).toBeNull(),
    );
    expect(board.parentElement?.classList.contains('can-scroll-right')).toBe(false);
  });

  it('starts an execution from an Open card before navigating to its workspace', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    const task = {
      id: taskId,
      projectId,
      title: 'Build endpoint',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/tasks') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ session: { id: 'session-1' }, alreadyRunning: false }), {
            status: 201,
          }),
        );
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    navigateMock.mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: `Start session for ${task.title}` }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/executions`,
        expect.objectContaining({ method: 'POST', body: '{}' }),
      ),
    );
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/tasks/$taskId',
        params: { taskId },
      }),
    );
  });

  it('moves an Open card to In Progress through the execution lifecycle when dropped', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    let task = {
      id: taskId,
      projectId,
      title: 'Drag me',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open',
      currentExecutionId: null as string | null,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/tasks/${taskId}/executions` && init?.method === 'POST') {
        task = {
          ...task,
          status: 'in_progress',
          currentExecutionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        };
        return Promise.resolve(
          new Response(JSON.stringify({ session: { id: 'session-1' }, alreadyRunning: false }), {
            status: 201,
          }),
        );
      }
      if (url === `/api/tasks/${taskId}` && !init?.method)
        return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    const cardButton = await screen.findByRole('button', { name: 'Open task Drag me' });
    const card = cardButton.closest('article');
    const targetLane = screen.getByLabelText('In Progress tasks');
    const dataTransfer = { effectAllowed: '', setData: vi.fn(), getData: vi.fn(() => taskId) };
    expect(card?.getAttribute('draggable')).toBe('true');
    fireEvent.dragStart(card!, { dataTransfer });
    fireEvent.dragOver(targetLane, { dataTransfer });
    fireEvent.drop(targetLane, { dataTransfer });

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/executions`,
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(task.status).toBe('in_progress');
    expect(fetchMock).toHaveBeenCalledWith(`/api/tasks/${taskId}`, expect.any(Object));
    expect(await screen.findByRole('button', { name: 'Open task Drag me' })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText('In Progress tasks').textContent).toContain('Drag me'),
    );
  });

  it('approves a Review card when dropped in Done and keeps updatedAt as a Date', async () => {
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    const projectId = '11111111-1111-4111-8111-111111111111';
    const reviewTask = {
      id: taskId,
      projectId,
      title: 'Approve me',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'review',
      currentExecutionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let currentTask = reviewTask;
    const doneTask = { ...reviewTask, status: 'done', updatedAt: '2026-12-18T01:00:00.000Z' };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes('/api/action-required') ||
        url.endsWith('/labels') ||
        url === '/api/projects'
      )
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/review/approve') && init?.method === 'POST') {
        currentTask = doneTask;
        return Promise.resolve(new Response(JSON.stringify(doneTask), { status: 200 }));
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([currentTask]), { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );
    const card = (await screen.findByRole('button', { name: 'Open task Approve me' })).closest(
      'article',
    )!;
    const dataTransfer = { effectAllowed: '', setData: vi.fn(), getData: vi.fn(() => taskId) };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(screen.getByLabelText('Done tasks'), { dataTransfer });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/review/approve`,
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Done tasks').textContent).toContain('Approve me'),
    );
    expect(client.getQueryData<Task[]>(['tasks', projectId])?.[0]?.updatedAt).toBeInstanceOf(Date);
  });

  it('moves a Review card to Monitoring through the manual transition API', async () => {
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    const projectId = '11111111-1111-4111-8111-111111111111';
    const reviewTask = {
      id: taskId,
      projectId,
      title: 'Monitor me',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'review',
      currentExecutionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let currentTask = reviewTask;
    const monitoringTask = {
      ...reviewTask,
      status: 'monitoring',
      updatedAt: '2026-12-18T01:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes('/api/action-required') ||
        url.endsWith('/labels') ||
        url === '/api/projects'
      )
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/transitions') && init?.method === 'POST') {
        currentTask = monitoringTask;
        return Promise.resolve(new Response(JSON.stringify(monitoringTask), { status: 200 }));
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([currentTask]), { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );
    const card = (await screen.findByRole('button', { name: 'Open task Monitor me' })).closest(
      'article',
    )!;
    const dataTransfer = { effectAllowed: '', setData: vi.fn(), getData: vi.fn(() => taskId) };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(screen.getByLabelText('Monitoring tasks'), { dataTransfer });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/transitions`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ command: 'manual_move', targetStatus: 'monitoring' }),
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Monitoring tasks').textContent).toContain('Monitor me'),
    );
    expect(client.getQueryData<Task[]>(['tasks', projectId])?.[0]?.updatedAt).toBeInstanceOf(Date);
  });

  it.each([
    ['open', 'done'],
    ['in_progress', 'review'],
    ['in_progress', 'monitoring'],
    ['review', 'in_progress'],
    ['review', 'monitoring'],
    ['monitoring', 'in_progress'],
    ['monitoring', 'done'],
  ] as const)('supports Board drag-and-drop for %s -> %s', async (from, to) => {
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    const projectId = '11111111-1111-4111-8111-111111111111';
    const initialTask = {
      id: taskId,
      projectId,
      title: `Move ${from} to ${to}`,
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: from,
      currentExecutionId: from === 'open' ? null : 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const movedTask = { ...initialTask, status: to, updatedAt: '2026-12-18T01:00:00.000Z' };
    let currentTask: typeof initialTask | typeof movedTask = initialTask;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes('/api/action-required') ||
        url.endsWith('/labels') ||
        url === '/api/projects'
      )
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/transitions') && init?.method === 'POST') {
        currentTask = movedTask;
        return Promise.resolve(new Response(JSON.stringify(movedTask), { status: 200 }));
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([currentTask]), { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    const card = (
      await screen.findByRole('button', { name: `Open task ${initialTask.title}` })
    ).closest('article')!;
    const dataTransfer = { effectAllowed: '', setData: vi.fn(), getData: vi.fn(() => taskId) };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(
      screen.getByLabelText(
        `${to === 'in_progress' ? 'In Progress' : to[0]!.toUpperCase() + to.slice(1)} tasks`,
      ),
      { dataTransfer },
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/transitions`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ command: 'manual_move', targetStatus: to }),
        }),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByLabelText(
          `${to === 'in_progress' ? 'In Progress' : to[0]!.toUpperCase() + to.slice(1)} tasks`,
        ).textContent,
      ).toContain(initialTask.title),
    );
  });

  it('reopens a Done card into Open and clears its previous execution', async () => {
    const taskId = 'abababab-abab-4bab-8bab-abababababab';
    const projectId = '11111111-1111-4111-8111-111111111111';
    const doneTask = {
      id: taskId,
      projectId,
      title: 'Reopen me',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'done',
      currentExecutionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const openTask = {
      ...doneTask,
      status: 'open',
      currentExecutionId: null,
      updatedAt: '2026-12-18T01:00:00.000Z',
    };
    let currentTask: typeof doneTask | typeof openTask = doneTask;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes('/api/action-required') ||
        url.endsWith('/labels') ||
        url === '/api/projects'
      )
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (
        url.endsWith('/transitions') &&
        init?.method === 'POST' &&
        init.body === JSON.stringify({ command: 'reopen_task' })
      ) {
        currentTask = openTask;
        return Promise.resolve(new Response(JSON.stringify(openTask), { status: 200 }));
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([currentTask]), { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );
    const card = (await screen.findByRole('button', { name: 'Open task Reopen me' })).closest(
      'article',
    )!;
    const dataTransfer = { effectAllowed: '', setData: vi.fn(), getData: vi.fn(() => taskId) };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(screen.getByLabelText('Open tasks'), { dataTransfer });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tasks/${taskId}/transitions`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ command: 'reopen_task' }),
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Open tasks').textContent).toContain('Reopen me'),
    );
    expect(client.getQueryData<Task[]>(['tasks', projectId])?.[0]?.currentExecutionId).toBeNull();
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
    expect(screen.queryByText('#44444444')).toBeNull();
    for (const status of ['Open', 'In Progress', 'Review', 'Monitoring', 'Done']) {
      expect(screen.getByRole('heading', { name: status })).toBeTruthy();
    }
    const card = screen.getByRole('button', { name: `Open task ${longTitle}` });
    expect(card).toBeTruthy();
    const workspaceLink = screen.getByRole('link', { name: /open workspace ai/i });
    expect(workspaceLink.getAttribute('href')).toBe('/tasks/44444444-4444-4444-8444-444444444444');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(card);
    const editDialog = await screen.findByRole('dialog', { name: 'Edit card' });
    expect(within(editDialog).getByText('TASK DETAILS · #44444444')).toBeTruthy();
    expect(editDialog.parentElement?.className).toContain('modal-backdrop');
    expect(editDialog.className).toContain('task-details-modal');
    expect(screen.getByRole('link', { name: /open task workspace/i }).getAttribute('href')).toBe(
      '/tasks/44444444-4444-4444-8444-444444444444',
    );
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
    const dueLabel = screen.getByTitle(/^Due soon ·/);
    expect(dueLabel.classList.contains('task-card-due-label')).toBe(true);
    expect(dueLabel.textContent).not.toContain('Due soon');
    expect(dueLabel.parentElement?.classList.contains('task-card-due-editor')).toBe(true);
    expect(screen.getByText('1/2 checklist')).toBeTruthy();
    expect(
      screen.getByText('1/2 checklist').parentElement?.classList.contains('task-card-meta-strip'),
    ).toBe(true);
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'no match' } });
    expect(screen.getByText('0 cards')).toBeTruthy();
    expect(screen.getByText('No matching tasks')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('button', { name: /Open task Fix search regression/ })).toBeTruthy();

    const labelSummary = screen.getByText(/^Labels/).closest('summary') as HTMLElement;
    fireEvent.click(labelSummary);
    const labelDetails = labelSummary.parentElement as HTMLDetailsElement;
    expect(labelDetails.open).toBe(true);
    fireEvent.keyDown(labelDetails, { key: 'Escape' });
    expect(labelDetails.open).toBe(false);
    expect(document.activeElement).toBe(labelSummary);
  });

  it('creates through the board dialog and shows the server-confirmed task after query refetch', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const createdTask = {
      id: '99999999-9999-4999-8999-999999999999',
      projectId,
      title: 'Created from board',
      description: 'Confirmed by API',
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let tasks: (typeof createdTask)[] = [];
    let listReads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/action-required'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.endsWith('/tasks') && init?.method === 'POST') {
          tasks = [createdTask];
          return Promise.resolve(new Response(JSON.stringify(createdTask), { status: 201 }));
        }
        if (url.endsWith('/tasks')) {
          listReads += 1;
          return Promise.resolve(new Response(JSON.stringify(tasks), { status: 200 }));
        }
        if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Open' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /new task/i }));
    fireEvent.change(screen.getByLabelText(/task title/i), {
      target: { value: createdTask.title },
    });
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: createdTask.description },
    });
    fireEvent.click(screen.getByRole('button', { name: /create task/i }));

    expect(
      await screen.findByRole('button', { name: `Open task ${createdTask.title}` }),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('created in Open');
    expect(listReads).toBeGreaterThanOrEqual(2);
  });

  it('updates the selected card from the server response and refetches the project task list', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    let task = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      projectId,
      title: 'Before edit',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let listReads = 0;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/tasks/${task.id}` && init?.method === 'PATCH') {
        task = { ...task, ...(JSON.parse(String(init.body)) as Partial<typeof task>) };
        return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
      }
      if (url.endsWith('/tasks')) {
        listReads += 1;
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      }
      if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Open task Before edit' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Saved from drawer' } });
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 2);
    const dueDateValue = `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, '0')}-${String(dueDate.getDate()).padStart(2, '0')}`;
    fireEvent.change(screen.getByLabelText('Due date', { selector: 'input' }), {
      target: { value: dueDateValue },
    });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    expect(await screen.findByRole('button', { name: 'Open task Saved from drawer' })).toBeTruthy();
    await waitFor(() => expect(task.dueDate).toBe(dueDateValue));
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/tasks/${task.id}`,
      expect.objectContaining({
        method: 'PATCH',
        body: expect.stringContaining(`"dueDate":"${dueDateValue}"`),
      }),
    );
    fireEvent.change(screen.getByLabelText('Filter by due date'), { target: { value: 'soon' } });
    expect(screen.getByText('1 card')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(listReads).toBeGreaterThanOrEqual(2);
  });

  it('updates a task due date directly from its board card without opening task details', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    let task = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      projectId,
      title: 'Schedule release',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null as string | null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/tasks/${task.id}` && init?.method === 'PATCH') {
        task = { ...task, ...(JSON.parse(String(init.body)) as Partial<typeof task>) };
        return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
      }
      if (url.endsWith('/tasks'))
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    const dueDate = await screen.findByLabelText('Due date for Schedule release');
    expect(screen.getByText('+ Due date')).toBeTruthy();
    const showPicker = vi.fn();
    Object.defineProperty(dueDate, 'showPicker', { configurable: true, value: showPicker });
    fireEvent.click(dueDate);
    expect(showPicker).toHaveBeenCalledOnce();
    fireEvent.change(dueDate, { target: { value: '2026-12-29' } });

    await waitFor(() => expect(task.dueDate).toBe('2026-12-29'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/tasks/${task.id}`,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ dueDate: '2026-12-29' }) }),
    );
  });

  it('preserves the board retry and per-lane empty states after a transient load failure', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    let taskReads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/action-required'))
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.endsWith('/labels')) return Promise.resolve(new Response('[]', { status: 200 }));
        if (url.endsWith('/tasks')) {
          taskReads += 1;
          if (taskReads === 1)
            return Promise.resolve(
              new Response(JSON.stringify({ error: 'Temporary outage' }), { status: 503 }),
            );
          return Promise.resolve(new Response('[]', { status: 200 }));
        }
        if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <BoardPage projectId={projectId} />
      </QueryClientProvider>,
    );

    expect((await screen.findByRole('alert')).textContent).toContain('Could not load tasks');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByText('No tasks yet')).toHaveLength(5);
    expect(taskReads).toBe(2);
  });
});
