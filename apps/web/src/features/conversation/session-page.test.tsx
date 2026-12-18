// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApprovalCard, SessionPage, scrollConversationToBottom, TurnView } from './session-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('standalone session loading and composer', () => {
  it('offers retry after a session load failure and restores the live composer', async () => {
    let sessionReads = 0;
    const sessionId = '44444444-4444-4444-8444-444444444444';
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Session loading retry',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'in_progress',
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
        if (url === `/api/sessions/${sessionId}`) {
          sessionReads += 1;
          return Promise.resolve(
            sessionReads === 1
              ? new Response(JSON.stringify({ error: 'temporary session outage' }), { status: 502 })
              : new Response(
                  JSON.stringify({
                    session: { id: sessionId, title: task.title, provider: 'opencode' },
                    execution: { id: task.currentExecutionId, status: 'running' },
                    task,
                  }),
                  { status: 200 },
                ),
          );
        }
        if (url === `/api/sessions/${sessionId}/approvals` || url === '/api/action-required') {
          return Promise.resolve(new Response('[]', { status: 200 }));
        }
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SessionPage sessionId={sessionId} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Could not load session.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: task.title })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Message the agent' })).toBeTruthy();
    expect(sessionReads).toBe(2);
  });

  it('allows choosing a model in the standalone session composer and sends follow-ups with it', async () => {
    const sessionId = '44444444-4444-4444-8444-444444444444';
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Session model selection',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'in_progress',
      currentExecutionId: '33333333-3333-4333-8333-333333333333',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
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
      if (url === `/api/tasks/${task.id}/models`)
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
      if (url === `/api/sessions/${sessionId}/messages` && init?.method === 'POST')
        return Promise.resolve(
          new Response(JSON.stringify({ messageId: 'message-1' }), { status: 201 }),
        );
      if (url === `/api/sessions/${sessionId}/approvals` || url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'EventSource',
      vi.fn().mockImplementation(() => ({
        onopen: null,
        onerror: null,
        onmessage: null,
        close: vi.fn(),
      })),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SessionPage sessionId={sessionId} />
      </QueryClientProvider>,
    );

    const modelTrigger = await screen.findByRole('button', {
      name: 'Model for follow-up: Provider default',
    });
    fireEvent.click(modelTrigger);
    fireEvent.click(await screen.findByRole('option', { name: 'Claude Sonnet 4 · anthropic' }));
    expect(modelTrigger.textContent).toContain('Claude Sonnet 4 · anthropic');

    fireEvent.change(screen.getByRole('textbox', { name: 'Message the agent' }), {
      target: { value: 'Continue with the selected model' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await vi.waitFor(() => {
      const request = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url) === `/api/sessions/${sessionId}/messages` && init?.method === 'POST',
      );
      expect(request).toBeDefined();
      expect(JSON.parse(String(request?.[1]?.body))).toEqual({
        text: 'Continue with the selected model',
        model: { providerId: 'anthropic', modelId: 'claude-sonnet-4' },
      });
    });
  });
});

describe('conversation auto-scroll', () => {
  it('scrolls the actual conversation feed in the embedded Task Detail workspace', () => {
    const taskScroll = document.createElement('div');
    taskScroll.className = 'task-session-scroll';
    const feed = document.createElement('div');
    feed.className = 'conversation-feed';
    taskScroll.append(feed);
    document.body.append(taskScroll);
    Object.defineProperty(feed, 'scrollHeight', { configurable: true, value: 920 });
    const outerScroll = vi.fn();
    const innerScroll = vi.fn();
    taskScroll.scrollTo = outerScroll;
    feed.scrollTo = innerScroll;

    scrollConversationToBottom(feed, true);

    expect(innerScroll).toHaveBeenCalledWith({ top: 920, behavior: 'auto' });
    expect(outerScroll).not.toHaveBeenCalled();
    taskScroll.remove();
  });

  it('keeps standalone sessions scrolling their own conversation feed', () => {
    const feed = document.createElement('div');
    Object.defineProperty(feed, 'scrollHeight', { configurable: true, value: 640 });
    const scroll = vi.fn();
    feed.scrollTo = scroll;

    scrollConversationToBottom(feed, false);

    expect(scroll).toHaveBeenCalledWith({ top: 640, behavior: 'auto' });
  });
});

describe('TurnView response metadata', () => {
  const turn = (status: 'streaming' | 'completed' | 'error') => ({
    id: 'assistant-1',
    role: 'assistant' as const,
    status,
    startedAt: 100,
    completedAt: 112,
    model: 'provider · model-x',
    parts: [{ id: 'text-1', type: 'text' as const, content: 'Finished response', rawEvents: [] }],
    rawEvents: [],
  });

  it.each(['streaming', 'error'] as const)(
    'hides copy and execution metadata while status is %s',
    (status) => {
      render(<TurnView turn={turn(status)} />);
      expect(screen.queryByRole('button', { name: 'Copy response' })).toBeNull();
      expect(screen.queryByText(/Total time/)).toBeNull();
      expect(screen.queryByText(/Model execute/)).toBeNull();
    },
  );

  it('shows copy and execution metadata after the response completes', () => {
    render(<TurnView turn={turn('completed')} />);
    expect(screen.getByRole('button', { name: 'Copy response' })).toBeTruthy();
    expect(screen.getByText('Total time · 12s')).toBeTruthy();
    expect(screen.getByText('provider · model-x')).toBeTruthy();
  });

  it('offers explicit apply actions for completed agent proposals', () => {
    const applyDescription = vi.fn();
    const applyChecklist = vi.fn();
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content: '## Execution plan\n- [ ] Add API validation\n- [ ] Cover it with tests',
              rawEvents: [],
            },
          ],
        }}
        onApplyDescription={applyDescription}
        onApplyChecklist={applyChecklist}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Apply to Description' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add 2 to Checklist' }));

    expect(applyDescription).toHaveBeenCalledWith(
      '## Execution plan\n- [ ] Add API validation\n- [ ] Cover it with tests',
    );
    expect(applyChecklist).toHaveBeenCalledWith(['Add API validation', 'Cover it with tests']);
  });

  it('shows average output tokens per second only when provider usage is available', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          rawEvents: [
            {
              id: 'message.updated',
              type: 'message.updated',
              occurredAt: 112,
              payload: { data: { info: { tokens: { output: 120 } } } },
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('10 tok/s')).toBeTruthy();
  });

  it('keeps tool calls inside one collapsed group instead of expanding them as a flat list', () => {
    const { container } = render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'tool-1',
              type: 'tool',
              toolName: 'Bash',
              toolState: 'completed',
              input: { command: 'pwd' },
              output: { result: '/workspace' },
            },
            {
              id: 'tool-2',
              type: 'tool',
              toolName: 'Read',
              toolState: 'completed',
              input: { filePath: 'README.md' },
              output: { content: 'Project readme' },
            },
          ] as never,
        }}
      />,
    );

    const group = container.querySelector('details.tool-activity-group');
    expect(group).toBeTruthy();
    expect(group?.hasAttribute('open')).toBe(false);
    expect(screen.getByText('2 calls')).toBeTruthy();
    expect(group?.querySelectorAll(':scope > details.tool-activity')).toHaveLength(2);
  });

  it('surfaces the latest tool activity without expanding the tool-call group', () => {
    render(
      <TurnView
        turn={{
          ...turn('streaming'),
          parts: [
            {
              id: 'tool-running',
              type: 'tool',
              toolName: 'shell',
              toolState: 'Running',
              input: { command: 'bun run typecheck' },
            },
          ] as never,
        }}
      />,
    );

    expect(screen.getByText(/Latest · shell · Running · bun run typecheck/)).toBeTruthy();
    expect(screen.getByText('1 call')).toBeTruthy();
  });

  it('shows concise command and file-target previews on expanded tool rows', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'tool-shell',
              type: 'tool',
              toolName: 'Bash',
              toolState: 'Completed',
              input: { command: 'bun test --watch=false' },
            },
            {
              id: 'tool-read',
              type: 'tool',
              toolName: 'Read',
              toolState: 'Completed',
              input: { filePath: 'apps/web/src/main.tsx' },
            },
          ] as never,
        }}
      />,
    );

    expect(screen.getByText('bun test --watch=false')).toBeTruthy();
    expect(screen.getByText('apps/web/src/main.tsx')).toBeTruthy();
    expect(screen.getAllByText('Completed')).toHaveLength(2);
  });

  it('adds a copy action to fenced markdown code blocks', () => {
    const { container } = render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content: '```bash\nbun run test\n```',
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    const codeBlock = container.querySelector('.markdown-code-block');
    expect(codeBlock?.querySelector('pre code')?.textContent?.trimEnd()).toBe('bun run test');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });

  it('does not add a redundant Response label inside an assistant turn', () => {
    render(<TurnView turn={turn('completed')} />);
    expect(screen.queryByText('Response')).toBeNull();
    expect(screen.getByText('Finished response')).toBeTruthy();
  });

  it('adds a navigable contents list for long responses with three or more sections', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content:
                '## Overview\n\nIntro.\n\n## Threat models\n\nDetails.\n\n## Checklist\n\nDone.',
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    const contents = screen.getByRole('navigation', { name: 'Response contents' });
    expect(contents.querySelectorAll('a')).toHaveLength(3);
    expect(document.getElementById('response-assistant-1-overview-1')).toBeTruthy();
    expect(document.getElementById('response-assistant-1-threat-models-1')).toBeTruthy();
    expect(document.getElementById('response-assistant-1-checklist-1')).toBeTruthy();
  });

  it('keeps the response contents outline hidden for short responses', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content: '## Overview\n\nIntro.\n\n## Details\n\nMore detail.',
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    expect(screen.queryByRole('navigation', { name: 'Response contents' })).toBeNull();
  });

  it('renders GFM task-list checkboxes inline, enabled, and clickable through their label', () => {
    const testTurn = {
      ...turn('completed'),
      parts: [
        {
          id: 'text-1',
          type: 'text' as const,
          content:
            '## Checklist nhanh cho Developer\n\n- [ ] Configure MCP\n- [x] Verify tools/list',
          rawEvents: [],
        },
      ],
    };
    const { container } = render(<TurnView turn={testTurn} />);
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    const firstCheckbox = checkboxes[0] as HTMLInputElement;
    const secondCheckbox = checkboxes[1] as HTMLInputElement;
    expect(firstCheckbox.disabled).toBe(false);
    expect(firstCheckbox.checked).toBe(false);
    expect(secondCheckbox.checked).toBe(true);
    expect(firstCheckbox.closest('li')?.className).toContain('task-list-item');
    expect(firstCheckbox.closest('ul')?.className).toContain('contains-task-list');

    const label = firstCheckbox.closest('label');
    expect(label).toBeTruthy();
    expect(label?.contains(firstCheckbox)).toBe(true);
    fireEvent.click(label as HTMLLabelElement);
    expect(firstCheckbox.checked).toBe(true);
  });

  it('preserves ordered and nested lists, inline formatting, tables, and fenced code', () => {
    const { container } = render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content: [
                '1. **Configure** `opencode.json(c)`',
                '   - Set `cli.json` and `default_agent`',
                '   - Check the `model` setting',
                '   - Import `@opencode/client` from `src/client.ts`, then run `bun test`.',
                '2. Start `opencode service` and inspect `/mcps`',
                '3. Verify `stio` transport $\\rightarrow$ tools $\\leftrightarrow$ agent',
                '',
                '| V1 | V2 |',
                '| --- | --- |',
                '| Legacy | Current |',
                '',
                '```bash',
                'echo "$\\rightarrow$ stio"',
                '```',
              ].join('\n'),
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    const orderedList = container.querySelector('.conversation-part > ol');
    expect(orderedList?.children).toHaveLength(3);
    expect(orderedList?.querySelector(':scope > li > ul')?.children).toHaveLength(3);
    expect(screen.getByText('Configure').tagName).toBe('STRONG');
    for (const value of [
      'opencode.json(c)',
      'cli.json',
      'default_agent',
      'model',
      'opencode service',
      '/mcps',
      '@opencode/client',
      'src/client.ts',
      'bun test',
    ]) {
      expect(screen.getByText(value).tagName).toBe('CODE');
    }
    expect(screen.getByText('@opencode/client').parentElement?.textContent).toContain(
      '@opencode/client from',
    );
    const thirdItem = orderedList?.children[2] as HTMLElement;
    expect(thirdItem.textContent).toContain('stdio');
    expect(thirdItem.textContent).toContain('→');
    expect(thirdItem.textContent).toContain('↔');
    expect(screen.getByText('stdio').tagName).toBe('CODE');
    expect(container.querySelector('.markdown-table-scroll table tbody tr td')?.textContent).toBe(
      'Legacy',
    );
    expect(container.querySelector('pre code.language-bash')?.textContent).toContain(
      '$\\rightarrow$ stdio',
    );
  });
});

describe('ApprovalCard', () => {
  it('renders provider-native form options and submits answers using the provider field key', () => {
    const onResolve = vi.fn();
    render(
      <ApprovalCard
        approval={{
          id: 'approval-1',
          kind: 'decision',
          title: 'Questions',
          createdAt: new Date().toISOString(),
          payload: {
            data: {
              form: {
                id: 'form-1',
                sessionID: 'session-1',
                title: 'Questions',
                fields: [
                  {
                    key: 'q0',
                    title: 'Choose option',
                    type: 'string',
                    required: true,
                    options: [
                      { value: 'Option A', label: 'Option A' },
                      { value: 'Option B', label: 'Option B' },
                    ],
                  },
                ],
              },
            },
          },
        }}
        pending={false}
        onResolve={onResolve}
      />,
    );

    expect(screen.getByText('Option A')).toBeTruthy();
    expect(screen.getByText('Option B')).toBeTruthy();
    const submit = screen.getByRole('button', { name: 'Submit answer' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    const choice = screen.getByRole('radio', { name: 'Option B' });
    fireEvent.click(choice);
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    expect(onResolve).toHaveBeenCalledWith({
      kind: 'decision',
      answer: { q0: 'Option B' },
    });
  });
});
