// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../app/app-shell';
import { TaskDetailPage } from './task-detail-page';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/tasks/22222222-2222-4222-8222-222222222222' }),
  useRouterState: () => false,
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('task detail workspace navigation', () => {
  it('disables starting a session when the model catalog cannot be loaded', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    const task = {
      id: taskId,
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Task with unavailable models',
      description: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input);
        if (url === `/api/tasks/${taskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/tasks/${taskId}/models`)
          return Promise.resolve(
            new Response(JSON.stringify({ error: 'agent_host_error' }), { status: 502 }),
          );
        if (url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Could not load models:/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Start session' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows a retryable session-load failure and then a clear missing-session state without changing review', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    const task = {
      id: taskId,
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Review with missing session',
      description: 'Review remains a human decision.',
      checklist: [
        { id: '66666666-6666-4666-8666-666666666661', text: 'First item', completed: true },
        { id: '66666666-6666-4666-8666-666666666662', text: 'Second item', completed: false },
      ],
      status: 'review',
      currentExecutionId: '33333333-3333-4333-8333-333333333333',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let sessionReads = 0;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `/api/tasks/${taskId}`)
        return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
      if (url === `/api/tasks/${taskId}/session`) {
        sessionReads += 1;
        return Promise.resolve(
          sessionReads === 1
            ? new Response(JSON.stringify({ error: 'agent_host_error' }), { status: 502 })
            : new Response('null', { status: 200 }),
        );
      }
      if (url === `/api/tasks/${taskId}/models`)
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/projects/${task.projectId}/tasks`)
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Could not load session.')).toBeTruthy();
    const workspaceTabs = screen.getByRole('navigation', { name: 'Task workspace panels' });
    expect(workspaceTabs.querySelector('.task-mobile-tabs-sidebar-toggle')).toBeTruthy();
    expect(workspaceTabs.querySelector('.agent-tab-status-dot')).toBeTruthy();
    fireEvent.click(workspaceTabs.querySelector('.task-mobile-tabs-sidebar-toggle') as HTMLElement);
    expect(
      document.querySelector('.task-navigation-sidebar')?.classList.contains('mobile-open'),
    ).toBe(true);
    const checklistSummary = document.querySelector('.task-checklist-summary');
    expect(checklistSummary?.textContent).toContain('1 of 2 completed');
    expect(checklistSummary?.querySelector('.task-section-count')?.textContent).toBe('2');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No active agent session.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Human review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    // AppShell also reads the active task session for the Agent queue.
    expect(sessionReads).toBeGreaterThanOrEqual(2);
    expect(
      fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST'),
    ).toBe(false);
  });

  it.each([
    ['stopped', 'Agent stopped'],
    ['failed', 'Execution error'],
  ])(
    'distinguishes a %s execution from a running agent',
    async (executionStatus, expectedLabel) => {
      const taskId = '22222222-2222-4222-8222-222222222222';
      const sessionId = '55555555-5555-4555-8555-555555555555';
      const task = {
        id: taskId,
        projectId: '11111111-1111-4111-8111-111111111111',
        title: 'Stopped execution review',
        description: null,
        checklist: [],
        status: 'review',
        currentExecutionId: '33333333-3333-4333-8333-333333333333',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      };
      vi.stubGlobal(
        'EventSource',
        vi.fn().mockImplementation(() => ({
          onopen: null,
          onerror: null,
          onmessage: null,
          close: vi.fn(),
        })),
      );
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === `/api/tasks/${taskId}`)
            return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
          if (url === `/api/tasks/${taskId}/session`)
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  session: { id: sessionId, title: task.title },
                  execution: { status: executionStatus },
                }),
                { status: 200 },
              ),
            );
          if (url === `/api/sessions/${sessionId}`)
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  session: { id: sessionId, title: task.title, provider: 'opencode' },
                  execution: { id: task.currentExecutionId, status: executionStatus },
                  task,
                }),
                { status: 200 },
              ),
            );
          if (url === `/api/sessions/${sessionId}/approvals`)
            return Promise.resolve(new Response('[]', { status: 200 }));
          if (url === `/api/tasks/${taskId}/models`)
            return Promise.resolve(new Response('[]', { status: 200 }));
          if (url === `/api/projects/${task.projectId}/tasks`)
            return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
          if (url === '/api/projects' || url === '/api/action-required')
            return Promise.resolve(new Response('[]', { status: 200 }));
          return Promise.resolve(new Response('[]', { status: 200 }));
        }),
      );
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <AppShell>
            <TaskDetailPage taskId={taskId} />
          </AppShell>
        </QueryClientProvider>,
      );

      expect(await screen.findByText(expectedLabel)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    },
  );

  it('keeps a completed review distinct from a delayed active-session load', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    const sessionId = '55555555-5555-4555-8555-555555555555';
    const task = {
      id: taskId,
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Completed execution awaiting review',
      description: null,
      checklist: [],
      status: 'review',
      currentExecutionId: '33333333-3333-4333-8333-333333333333',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    let resolveActiveSession!: (response: Response) => void;
    const activeSessionResponse = new Promise<Response>((resolve) => {
      resolveActiveSession = resolve;
    });
    const eventSources: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      close: () => void;
    }> = [];
    vi.stubGlobal(
      'EventSource',
      vi.fn().mockImplementation(() => {
        const source = { onmessage: null, close: vi.fn() } as {
          onmessage: ((event: MessageEvent) => void) | null;
          close: () => void;
        };
        eventSources.push(source);
        return source;
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === `/api/tasks/${taskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/tasks/${taskId}/session`) return activeSessionResponse;
        if (url === `/api/tasks/${taskId}/models`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === `/api/projects/${task.projectId}/tasks`)
          return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
        if (url === '/api/projects' || url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === `/api/sessions/${sessionId}`)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                session: { id: sessionId, title: task.title, provider: 'opencode' },
                execution: { id: task.currentExecutionId, status: 'completed' },
                task,
              }),
              { status: 200 },
            ),
          );
        if (url === `/api/sessions/${sessionId}/approvals`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Completed · Ready for review')).toBeTruthy();
    expect(screen.getByText('Loading active session…')).toBeTruthy();
    expect(screen.queryByText('Agent running')).toBeNull();
    expect(screen.queryByText('Working')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Review feedback' }), {
      target: { value: 'Please keep the review actions available.' },
    });
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(
      (screen.getByRole('button', { name: 'Request changes' }) as HTMLButtonElement).disabled,
    ).toBe(false);

    await act(async () => {
      resolveActiveSession(
        new Response(
          JSON.stringify({
            session: { id: sessionId, title: task.title },
            execution: { status: 'completed' },
          }),
          { status: 200 },
        ),
      );
    });
    await screen.findByText('Waiting for the agent to respond…');
    await vi.waitFor(() => expect(eventSources.length).toBeGreaterThan(0));
    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 1,
          eventType: 'message.updated',
          createdAt: '2026-12-18T00:00:01.000Z',
          payload: {
            data: {
              info: {
                id: 'assistant-message',
                role: 'assistant',
                time: { completed: 2 },
              },
            },
          },
        }),
      } as MessageEvent);
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 2,
          eventType: 'message.part.updated',
          createdAt: '2026-12-18T00:00:02.000Z',
          payload: {
            data: {
              info: { id: 'assistant-message', role: 'assistant' },
              part: {
                id: 'assistant-text',
                type: 'text',
                text: 'Implementation is ready for review.',
              },
            },
          },
        }),
      } as MessageEvent);
    });
    expect(await screen.findByText('Implementation is ready for review.')).toBeTruthy();
    expect(screen.queryByText('Loading active session…')).toBeNull();
    expect(screen.queryByText('Agent running')).toBeNull();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(
      (screen.getByRole('button', { name: 'Request changes' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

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
      vi.fn().mockImplementation((input: RequestInfo | URL, _init?: RequestInit) => {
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
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: '66666666-6666-4666-8666-666666666666',
                  sessionId: '77777777-7777-4777-8777-777777777777',
                  sessionTitle: 'Session waiting for permission',
                  kind: 'permission',
                  title: 'Read workspace',
                  createdAt: '2026-12-06T00:00:00.000Z',
                },
              ]),
              { status: 200 },
            ),
          );
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rendered = render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={currentTaskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    const boardLink = await screen.findByRole('link', { name: 'Project board' });
    expect(boardLink.getAttribute('href')).toBe(`/projects/${projectId}/board`);
    expect(screen.getByRole('link', { name: 'Workspace' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Current task' }).className).toContain(
      'task-title-heading',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: /Recent tasks/ }));
    const recentLink = await screen.findByRole('link', { name: /Recent review task/ });
    expect(recentLink.getAttribute('href')).toBe(`/tasks/${recentTaskId}`);
    expect(screen.getByRole('link', { name: /Current task/ }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: /Current task/ })).toBeTruthy();
    expect(screen.getByText('OPEN')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Checklist' })).toBeTruthy();
    expect(document.querySelector('.task-context-header .task-context-meta')).toBeNull();
    expect(document.querySelector('.task-context-meta-grid')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Edit card' })).toBeNull();
    fireEvent.click(document.querySelector('.task-details-heading-trigger') as HTMLButtonElement);
    expect(await screen.findByRole('dialog', { name: 'Edit card' })).toBeTruthy();
    expect(screen.getByLabelText('Due date')).toBeTruthy();
    expect(document.querySelector('.task-context-meta-grid')).toBeNull();
    expect(document.querySelector('.task-workspace-grid')).toBeTruthy();
    expect(document.querySelector('.agent-workspace-header')?.textContent).toContain('AI Agent');
    const actionRequiredBell = await screen.findByRole('button', {
      name: 'Action Required, 1 pending',
    });
    expect(actionRequiredBell.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(actionRequiredBell);
    expect(await screen.findByRole('dialog', { name: 'Action Required' })).toBeTruthy();
    const openSessionLink = screen.getByRole('link', { name: 'Open session' });
    expect(openSessionLink.getAttribute('href')).toBe(
      '/sessions/77777777-7777-4777-8777-777777777777',
    );
    expect(
      screen.getByRole('navigation', { name: 'Recent tasks' }).querySelectorAll('a'),
    ).toHaveLength(9);
    expect(screen.getByRole('link', { name: /Older task 1/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Older task 7/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Older task 2/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.queryByText('Recent review task')).toBeNull();
    expect(window.localStorage.getItem('forgélane.sidebar.mode')).toBe('rail');
    expect(screen.getByRole('link', { name: 'Project board' })).toBeTruthy();
    rendered.unmount();
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={currentTaskId} />
        </AppShell>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'Expand sidebar' });
    expect(screen.queryByText('Recent review task')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(await screen.findByText('Recent review task')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open workspace navigation' }));
    expect(
      document.querySelector('.task-navigation-sidebar')?.classList.contains('mobile-open'),
    ).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(
      document.querySelector('.task-navigation-sidebar')?.classList.contains('mobile-open'),
    ).toBe(false);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Open workspace navigation' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open workspace navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace navigation' }));
    expect(
      document.querySelector('.task-navigation-sidebar')?.classList.contains('mobile-open'),
    ).toBe(false);
  });

  it.each([
    { status: 'in_progress', shouldShowReview: false },
    { status: 'review', shouldShowReview: true },
  ])(
    'shows Human Review only in review status (status: $status)',
    async ({ status, shouldShowReview }) => {
      const projectId = '11111111-1111-4111-8111-111111111111';
      const currentTaskId = '22222222-2222-4222-8222-222222222222';
      const task = {
        id: currentTaskId,
        projectId,
        title: 'Task under execution',
        description: null,
        status,
        currentExecutionId: null,
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      };

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === `/api/tasks/${currentTaskId}`)
            return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
          if (url === `/api/tasks/${currentTaskId}/models`)
            return Promise.resolve(new Response('[]', { status: 200 }));
          if (url === `/api/projects/${projectId}/tasks`)
            return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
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

      if (shouldShowReview) {
        const conversation = await screen.findByRole('region', { name: 'Conversation' });
        expect(conversation.classList.contains('task-conversation-region')).toBe(true);
        expect(conversation.classList.contains('task-conversation-workspace')).toBe(true);
        const reviewBar = await screen.findByRole('region', { name: 'Human review' });
        expect(reviewBar.classList.contains('task-action-bar')).toBe(true);
        expect(reviewBar.classList.contains('task-review-panel')).toBe(true);
        const approveButton = screen.getByRole('button', { name: 'Approve' });
        const requestChangesButton = screen.getByRole('button', { name: 'Request changes' });
        expect(approveButton.className).toContain('button-compact');
        expect(requestChangesButton.className).toContain('button-compact');
        expect(approveButton.className).toContain('button-quiet');
        expect(requestChangesButton.className).toContain('button-primary');
        expect(approveButton.parentElement).toBe(requestChangesButton.parentElement);
        expect(approveButton.parentElement?.classList.contains('review-composer-actions')).toBe(
          true,
        );
        expect(screen.queryByText('HUMAN REVIEW')).toBeNull();
        expect(screen.queryByText('Continue the conversation or approve the result')).toBeNull();
        const feedbackInput = screen.getByPlaceholderText(
          'Ask for a change, clarification, or another improvement…',
        );
        expect(feedbackInput.classList.contains('task-review-feedback')).toBe(true);
        expect(feedbackInput.getAttribute('aria-label')).toBe('Review feedback');
        expect(screen.queryByText('Feedback required')).toBeNull();
        const modelTrigger = screen.getByRole('button', { name: /Provider default/ });
        expect(modelTrigger.getAttribute('title')).toBe('Provider default');
        expect(modelTrigger.closest('.review-composer-footer')).toBe(
          approveButton.closest('.review-composer-footer'),
        );
        expect(screen.getByText("Review the agent's work before approving.").className).toContain(
          'review-helper-text',
        );
        const suggestions = screen.getByRole('toolbar', { name: 'Review prompt suggestions' });
        expect(suggestions.classList.contains('agent-quick-prompts')).toBe(true);
        expect(
          ['Fix remaining issues', 'Clarify acceptance criteria', 'Summarize changes'].every(
            (label) => screen.getByRole('button', { name: label }).parentElement === suggestions,
          ),
        ).toBe(true);
        expect(reviewBar.querySelector('.review-model-field')).toBeTruthy();
        expect(reviewBar.querySelector('.review-composer-actions')).toBe(
          approveButton.parentElement,
        );
      } else {
        await screen.findByText('No active agent session.');
        const conversation = screen.getByRole('region', { name: 'Conversation' });
        expect(conversation.classList.contains('task-conversation-region')).toBe(true);
        expect(screen.queryByRole('region', { name: 'Human review' })).toBeNull();
        expect(screen.queryByText('HUMAN REVIEW')).toBeNull();
      }
    },
  );

  it('sends review composer feedback immediately as a follow-up execution', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const currentTaskId = '22222222-2222-4222-8222-222222222222';
    const task = {
      id: currentTaskId,
      projectId,
      title: 'Task under review',
      description: null,
      status: 'review',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `/api/tasks/${currentTaskId}`)
        return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
      if (url === `/api/tasks/${currentTaskId}/models`)
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'claude-sonnet-4',
                providerId: 'anthropic',
                name: 'Claude Sonnet 4',
                enabled: true,
              },
            ]),
            { status: 200 },
          ),
        );
      if (url === `/api/projects/${projectId}/tasks`)
        return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
      if (url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/tasks/${currentTaskId}/review/request-changes` && init?.method === 'POST')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              execution: { id: '44444444-4444-4444-8444-444444444444', status: 'running' },
              session: { id: '55555555-5555-4555-8555-555555555555', title: 'Task under review' },
              task: { ...task, status: 'in_progress' },
              alreadyRunning: false,
            }),
            { status: 201 },
          ),
        );
      return Promise.resolve(new Response('null', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={currentTaskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    const feedback = await screen.findByRole('textbox', { name: 'Review feedback' });
    const modelTrigger = screen.getByRole('button', {
      name: 'Model for follow-up: Provider default',
    });
    fireEvent.click(modelTrigger);
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('listbox', { name: 'Available models' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Claude Sonnet 4 · anthropic' }));
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(modelTrigger.textContent).toContain('Claude Sonnet 4 · anthropic');
    expect(modelTrigger.getAttribute('title')).toBe('Claude Sonnet 4 · anthropic');
    expect(
      screen.getByRole('button', {
        name: 'Model for follow-up: Claude Sonnet 4 · anthropic',
      }),
    ).toBe(modelTrigger);

    fireEvent.click(modelTrigger);
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(document.body);
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(modelTrigger);
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(modelTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(modelTrigger);

    fireEvent.change(feedback, { target: { value: 'Add an integration test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));

    await vi.waitFor(() => {
      const request = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url) === `/api/tasks/${currentTaskId}/review/request-changes` &&
          (init as RequestInit | undefined)?.method === 'POST',
      );
      expect(request).toBeDefined();
      if (!request) throw new Error('Expected review feedback request');
      expect(JSON.parse(String((request[1] as RequestInit).body))).toEqual({
        feedback: 'Add an integration test',
        model: { providerId: 'anthropic', modelId: 'claude-sonnet-4' },
      });
    });
  });

  it('shows the active session model until a follow-up model is explicitly selected', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const currentTaskId = '22222222-2222-4222-8222-222222222222';
    const sessionId = '55555555-5555-4555-8555-555555555555';
    const task = {
      id: currentTaskId,
      projectId,
      title: 'Task under review',
      description: null,
      status: 'review',
      currentExecutionId: '44444444-4444-4444-8444-444444444444',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    const eventSources: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      close: () => void;
    }> = [];
    vi.stubGlobal(
      'EventSource',
      vi.fn().mockImplementation(() => {
        const source = { onmessage: null, close: vi.fn() } as {
          onmessage: ((event: MessageEvent) => void) | null;
          close: () => void;
        };
        eventSources.push(source);
        return source;
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input);
        if (url === `/api/tasks/${currentTaskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/tasks/${currentTaskId}/models`)
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: 'claude-sonnet-4',
                  providerId: 'anthropic',
                  name: 'Claude Sonnet 4',
                  enabled: true,
                },
              ]),
              { status: 200 },
            ),
          );
        if (url === `/api/tasks/${currentTaskId}/session`)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                session: { id: sessionId, title: 'Task session' },
                execution: { status: 'completed' },
              }),
              { status: 200 },
            ),
          );
        if (url === `/api/sessions/${sessionId}`)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                session: { id: sessionId, title: 'Task session', provider: 'opencode' },
                execution: { id: task.currentExecutionId, status: 'completed' },
                task,
              }),
              { status: 200 },
            ),
          );
        if (url === `/api/sessions/${sessionId}/approvals`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === `/api/projects/${projectId}/tasks`)
          return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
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

    const modelTrigger = await screen.findByRole('button', {
      name: 'Model for follow-up: Provider default',
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Review feedback' }), {
      target: { value: 'Please keep the review actions available.' },
    });
    await vi.waitFor(() => expect(eventSources.length).toBeGreaterThan(0));
    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 1,
          eventType: 'session.step.started',
          createdAt: '2026-12-05T00:00:01.000Z',
          payload: {
            data: {
              assistantMessageID: 'assistant-1',
              model: { providerID: 'anthropic', modelID: 'claude-sonnet-4' },
            },
          },
        }),
      } as MessageEvent);
    });

    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 2,
          eventType: 'session.tool.called',
          createdAt: '2026-12-05T00:00:02.000Z',
          payload: {
            data: {
              assistantMessageID: 'assistant-1',
              id: 'subagent-call-1',
              name: 'task',
              input: { subagent_type: 'explore' },
            },
          },
        }),
      } as MessageEvent);
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 3,
          eventType: 'session.execution.succeeded',
          createdAt: '2026-12-05T00:00:03.000Z',
          payload: { data: {} },
        }),
      } as MessageEvent);
    });

    await vi.waitFor(() =>
      expect(document.querySelector('.running-subagent-indicator')?.textContent).toBe(
        '1 subagent running',
      ),
    );
    await vi.waitFor(() =>
      expect(document.querySelector('.agent-state-label')?.textContent).toContain(
        '1 subagent running',
      ),
    );
    expect(screen.getByText('Working')).toBeTruthy();
    expect(screen.getByText(/Latest · task · Running/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: 'Request changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 4,
          eventType: 'session.tool.success',
          createdAt: '2026-12-05T00:00:04.000Z',
          payload: {
            data: {
              assistantMessageID: 'assistant-1',
              id: 'subagent-call-1',
              name: 'task',
              content: 'Subagent finished.',
            },
          },
        }),
      } as MessageEvent);
    });
    await vi.waitFor(() =>
      expect(document.querySelector('.running-subagent-indicator')).toBeNull(),
    );
    expect(screen.getByText('Completed · Ready for review')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 5,
          eventType: 'session.step.started',
          createdAt: '2026-12-05T00:00:05.000Z',
          payload: { data: { assistantMessageID: 'assistant-2' } },
        }),
      } as MessageEvent);
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 6,
          eventType: 'session.text.delta',
          createdAt: '2026-12-05T00:00:06.000Z',
          payload: {
            data: { assistantMessageID: 'assistant-2', ordinal: 0, delta: 'Still working.' },
          },
        }),
      } as MessageEvent);
    });
    await vi.waitFor(() => expect(screen.getByText('Agent running')).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: 'Request changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    act(() => {
      eventSources[0]?.onmessage?.({
        data: JSON.stringify({
          id: 7,
          eventType: 'session.idle',
          createdAt: '2026-12-05T00:00:07.000Z',
          payload: { data: { sessionID: sessionId } },
        }),
      } as MessageEvent);
    });
    await vi.waitFor(() => expect(screen.getByText('Completed · Ready for review')).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(
      (screen.getByRole('button', { name: 'Request changes' }) as HTMLButtonElement).disabled,
    ).toBe(false);

    expect(
      await screen.findByRole('button', {
        name: 'Model for follow-up: Claude Sonnet 4 · anthropic',
      }),
    ).toBe(modelTrigger);
    fireEvent.click(modelTrigger);
    expect(
      screen
        .getByRole('option', { name: 'Claude Sonnet 4 · anthropic' })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('uses the same compact bottom composer toolbar while an execution is running', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const currentTaskId = '22222222-2222-4222-8222-222222222222';
    const sessionId = '55555555-5555-4555-8555-555555555555';
    const task = {
      id: currentTaskId,
      projectId,
      title: 'Task under execution',
      description: null,
      status: 'in_progress',
      currentExecutionId: '44444444-4444-4444-8444-444444444444',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    vi.stubGlobal(
      'EventSource',
      vi.fn().mockImplementation(() => ({ close: vi.fn() })),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === `/api/tasks/${currentTaskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/tasks/${currentTaskId}/models`)
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: 'claude-sonnet-4',
                  providerId: 'anthropic',
                  name: 'Claude Sonnet 4',
                  enabled: true,
                },
              ]),
              { status: 200 },
            ),
          );
        if (url === `/api/tasks/${currentTaskId}/session`)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                session: { id: sessionId, title: 'Task session' },
                execution: { status: 'running' },
              }),
              { status: 200 },
            ),
          );
        if (url === `/api/sessions/${sessionId}`)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                session: { id: sessionId, title: 'Task session', provider: 'opencode' },
                execution: { id: task.currentExecutionId, status: 'running' },
                task,
              }),
              { status: 200 },
            ),
          );
        if (url === `/api/sessions/${sessionId}/approvals`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === `/api/projects/${projectId}/tasks`)
          return Promise.resolve(new Response(JSON.stringify([task]), { status: 200 }));
        if (url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === `/api/sessions/${sessionId}/messages` && init?.method === 'POST')
          return Promise.resolve(
            new Response(JSON.stringify({ messageId: 'user-message-1' }), { status: 201 }),
          );
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={currentTaskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    const textarea = await screen.findByRole('textbox', { name: 'Message the agent' });
    expect(textarea.getAttribute('placeholder')).toBe('Steer the agent or add context…');
    const composer = container.querySelector('.embedded-session-composer.task-composer');
    expect(composer).toBeTruthy();
    expect(composer?.classList.contains('task-action-bar')).toBe(true);
    expect(composer?.querySelector('.task-composer-toolbar')).toBeTruthy();
    const workspace = container.querySelector('.task-conversation-workspace');
    const feed = workspace?.querySelector('.embedded-session .conversation-feed');
    expect(workspace).toBeTruthy();
    expect(workspace?.closest('.task-detail-shell')).toBeTruthy();
    expect(workspace?.classList.contains('review-workspace')).toBe(true);
    expect(feed?.parentElement?.classList.contains('session-content')).toBe(true);
    expect(feed?.classList.contains('task-conversation-scroll')).toBe(true);
    expect(composer?.parentElement).toBe(feed?.parentElement);
    expect(
      screen.getByRole('button', { name: 'Model for follow-up: Provider default' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    expect(screen.getByText('Agent running')).toBeTruthy();
    const modelTrigger = screen.getByRole('button', {
      name: 'Model for follow-up: Provider default',
    });
    expect(modelTrigger.getAttribute('aria-haspopup')).toBe('listbox');
    fireEvent.click(modelTrigger);
    const modelMenu = await screen.findByRole('listbox', { name: 'Available models' });
    expect(modelMenu.parentElement?.parentElement).toBe(document.body);
    expect(modelMenu.parentElement?.getAttribute('style')).toContain('position: fixed');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search follow-up models' }), {
      target: { value: 'Claude' },
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Claude Sonnet 4 · anthropic' }));
    expect(modelTrigger.textContent).toContain('Claude Sonnet 4 · anthropic');
    const quickPrompt = screen.getByRole('button', { name: 'Break into checklist' });
    fireEvent.click(quickPrompt);
    expect((textarea as HTMLTextAreaElement).value).toBe('Break into checklist');
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await vi.waitFor(() => {
      const sendRequest = (
        vi.mocked(fetch).mock.calls as unknown as Array<[RequestInfo | URL, RequestInit?]>
      ).find(
        ([url, init]) =>
          String(url) === `/api/sessions/${sessionId}/messages` && init?.method === 'POST',
      );
      expect(sendRequest).toBeDefined();
      expect(JSON.parse(String(sendRequest?.[1]?.body))).toEqual({
        text: 'Break into checklist',
        model: { providerId: 'anthropic', modelId: 'claude-sonnet-4' },
      });
    });
    expect(composer?.querySelector('.embedded-session-message-label')).toBeNull();
  });

  it('persists explicit description and checklist edits and supports collapsing the agent pane', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const taskId = '22222222-2222-4222-8222-222222222222';
    const task = {
      id: taskId,
      projectId,
      title: 'Task workspace test',
      description: 'Original description',
      checklist: [],
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    let currentTask = task;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `/api/tasks/${taskId}` && init?.method === 'PATCH') {
        currentTask = { ...currentTask, ...JSON.parse(String(init.body)) };
        return Promise.resolve(new Response(JSON.stringify(currentTask), { status: 200 }));
      }
      if (url === `/api/tasks/${taskId}`)
        return Promise.resolve(new Response(JSON.stringify(currentTask), { status: 200 }));
      if (url === `/api/tasks/${taskId}/models`)
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url === `/api/projects/${projectId}/tasks`)
        return Promise.resolve(new Response(JSON.stringify([currentTask]), { status: 200 }));
      if (url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container, unmount } = render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    await screen.findByText('Original description');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Task description in Markdown' }), {
      target: { value: 'Updated description from user' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save description' }));
    await screen.findByText('Updated description from user');

    fireEvent.change(screen.getByRole('textbox', { name: 'New checklist item' }), {
      target: { value: 'Add regression coverage' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    await screen.findByText('Add regression coverage');
    expect(currentTask.checklist).toHaveLength(1);
    expect(currentTask.checklist[0]).toMatchObject({
      text: 'Add regression coverage',
      completed: false,
    });

    const workspaceGrid = container.querySelector('.task-workspace-grid');
    expect(workspaceGrid?.classList.contains('task-pane-collapsed')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Task pane' }));
    expect(workspaceGrid?.classList.contains('task-pane-collapsed')).toBe(true);
    expect(window.localStorage.getItem(`forgelane:task-pane-collapsed:${taskId}`)).toBe('true');
    expect(container.querySelector('.task-context-panel')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand Task pane' })).toBeTruthy();
    expect(container.querySelector('.agent-workspace')?.classList.contains('is-collapsed')).toBe(
      false,
    );
    unmount();

    const reloaded = render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Task workspace test' });
    const reloadedWorkspaceGrid = reloaded.container.querySelector('.task-workspace-grid');
    expect(reloadedWorkspaceGrid?.classList.contains('task-pane-collapsed')).toBe(true);
    expect(screen.getByRole('button', { name: 'Expand Task pane' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Task pane' }));
    expect(reloadedWorkspaceGrid?.classList.contains('task-pane-collapsed')).toBe(false);
    expect(screen.getByRole('button', { name: 'Collapse Task pane' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse AI Agent workspace' }));
    expect(
      reloaded.container.querySelector('.agent-workspace')?.classList.contains('is-collapsed'),
    ).toBe(true);
    expect(window.localStorage.getItem(`forgelane:ai-workspace-collapsed:${taskId}`)).toBe('true');
    reloaded.unmount();
    const aiWorkspaceReloaded = render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'Expand AI workspace' });
    expect(
      aiWorkspaceReloaded.container
        .querySelector('.agent-workspace')
        ?.classList.contains('is-collapsed'),
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Expand AI workspace' }));
    expect(
      aiWorkspaceReloaded.container
        .querySelector('.agent-workspace')
        ?.classList.contains('is-collapsed'),
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'AI Agent' }));
    expect(
      aiWorkspaceReloaded.container
        .querySelector('.agent-workspace')
        ?.classList.contains('mobile-active'),
    ).toBe(true);

    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url) === `/api/tasks/${taskId}` &&
          (init as RequestInit | undefined)?.method === 'PATCH',
      ),
    ).toBe(true);
  });

  it('retains a checklist draft when saving the item fails', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    const task = {
      id: taskId,
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Checklist save failure',
      description: null,
      checklist: [],
      status: 'open',
      currentExecutionId: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === `/api/tasks/${taskId}` && init?.method === 'PATCH')
          return Promise.resolve(
            new Response(JSON.stringify({ error: 'temporary failure' }), { status: 500 }),
          );
        if (url === `/api/tasks/${taskId}`)
          return Promise.resolve(new Response(JSON.stringify(task), { status: 200 }));
        if (url === `/api/tasks/${taskId}/models`)
          return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === '/api/projects') return Promise.resolve(new Response('[]', { status: 200 }));
        if (url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AppShell>
          <TaskDetailPage taskId={taskId} />
        </AppShell>
      </QueryClientProvider>,
    );

    const draft = await screen.findByRole('textbox', { name: 'New checklist item' });
    fireEvent.change(draft, { target: { value: 'Keep this unsaved item' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect((draft as HTMLInputElement).value).toBe('Keep this unsaved item');
  });
});
