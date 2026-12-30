// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationBell } from './notification-bell';

const sessionA = '44444444-4444-4444-8444-444444444444';
const sessionB = '66666666-6666-4666-8666-666666666666';
const permissionId = '55555555-5555-4555-8555-555555555555';
const decisionId = '77777777-7777-4777-8777-777777777777';

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: permissionId,
    sessionId: sessionA,
    sessionTitle: 'Implement auth',
    kind: 'permission',
    title: 'Run tests',
    payload: { data: { message: 'Run the test suite', resources: ['bun test'] } },
    createdAt: new Date(Date.now() - 120_000).toISOString(),
    ...overrides,
  };
}

function renderBell(currentSessionId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NotificationBell {...(currentSessionId ? { currentSessionId } : {})} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('Action Required action center', () => {
  it('defaults to This session, groups approvals, switches to All and opens a session explicitly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            item(),
            item({
              id: decisionId,
              sessionId: sessionB,
              sessionTitle: 'Update board',
              kind: 'decision',
              title: 'Choose approach',
              payload: {
                data: { form: { fields: [{ key: 'choice', type: 'text', title: 'Choice' }] } },
              },
            }),
          ]),
          { status: 200 },
        ),
      ),
    );
    renderBell(sessionA);

    const trigger = await screen.findByRole('button', { name: 'Action Required, 2 pending' });
    expect(within(trigger).getByText('2')).toBeTruthy();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Action Required' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const close = screen.getByRole('button', { name: 'Close Action Required' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getAllByRole('link', { name: 'Open session' })[0]);
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    expect(screen.queryByText('No pending actions for this session')).toBeNull();
    expect(screen.getByRole('region', { name: 'Implement auth' })).toBeTruthy();
    expect(screen.queryByText('Update board')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText('Update board')).toBeTruthy();
    expect(screen.getByText('Choose approach')).toBeTruthy();
    const updateBoardGroup = screen.getByRole('region', { name: 'Update board' });
    expect(
      within(updateBoardGroup).getByRole('link', { name: 'Open session' }).getAttribute('href'),
    ).toBe(`/sessions/${sessionB}`);

    fireEvent.pointerDown(document.body);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Action Required' })).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('resolves a permission inline and keeps the board context', async () => {
    let pending = [item()];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/action-required')
        return new Response(JSON.stringify(pending), { status: 200 });
      if (String(input).endsWith(`/api/approvals/${permissionId}/resolve`)) {
        expect(JSON.parse(String(init?.body))).toEqual({ kind: 'permission', decision: 'once' });
        pending = [];
        return new Response(JSON.stringify({ alreadyResolved: false }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 1 pending' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Allow once' }));

    await waitFor(() => expect(screen.queryByText('Run tests')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Action Required' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/approvals/55555555-5555-4555-8555-555555555555/resolve',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('maps Allow always and Deny to their provider-native permission resolutions', async () => {
    let pending = [
      item({ id: '88888888-8888-4888-8888-888888888888', title: 'Persistent permission' }),
      item({ id: '99999999-9999-4999-8999-999999999999', title: 'Rejected permission' }),
    ];
    const resolutions: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/action-required')
          return new Response(JSON.stringify(pending), { status: 200 });
        if (String(input).includes('/api/approvals/') && String(input).endsWith('/resolve')) {
          resolutions.push(JSON.parse(String(init?.body)));
          const approvalId = String(input).split('/').at(-2);
          pending = pending.filter((approval) => approval.id !== approvalId);
          return new Response(JSON.stringify({ alreadyResolved: false }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      }),
    );
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 2 pending' }));

    const persistentCard = screen
      .getByText('Persistent permission')
      .closest<HTMLElement>('.action-center-item');
    if (!persistentCard) throw new Error('Persistent permission card not found');
    fireEvent.click(within(persistentCard).getByRole('button', { name: 'Allow always' }));
    await waitFor(() => expect(screen.queryByText('Persistent permission')).toBeNull());

    const rejectedCard = screen
      .getByText('Rejected permission')
      .closest<HTMLElement>('.action-center-item');
    if (!rejectedCard) throw new Error('Rejected permission card not found');
    fireEvent.click(within(rejectedCard).getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(screen.queryByText('Rejected permission')).toBeNull());
    expect(resolutions).toEqual([
      { kind: 'permission', decision: 'always' },
      { kind: 'permission', decision: 'reject' },
    ]);
  });

  it('submits structured decisions and retains the card with retry after a failed resolution', async () => {
    let attempts = 0;
    let resolved = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/action-required')
          return new Response(
            JSON.stringify(
              resolved
                ? []
                : [
                    item({
                      id: decisionId,
                      kind: 'decision',
                      title: 'Choose approach',
                      payload: {
                        data: {
                          form: { fields: [{ key: 'choice', type: 'text', title: 'Choice' }] },
                        },
                      },
                    }),
                  ],
            ),
            { status: 200 },
          );
        if (String(input).endsWith(`/api/approvals/${decisionId}/resolve`)) {
          attempts += 1;
          expect(JSON.parse(String(init?.body))).toEqual({
            kind: 'decision',
            answer: { choice: 'Ship it' },
          });
          if (attempts === 1)
            return new Response(JSON.stringify({ error: 'temporary_failure' }), { status: 502 });
          resolved = true;
          return new Response(JSON.stringify({ alreadyResolved: false }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      }),
    );
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 1 pending' }));
    fireEvent.change(screen.getByLabelText('Choice *'), { target: { value: 'Ship it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Choice *')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('Choose approach')).toBeNull());
    expect(attempts).toBe(2);
  });

  it('hides This session outside session context and closes on Escape', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 0 pending' }));
    expect(screen.queryByRole('button', { name: 'This session' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Action Required' })).toBeNull(),
    );
  });

  it('shows a retryable inbox error without presenting a false empty state', async () => {
    let reads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        reads += 1;
        return Promise.resolve(
          reads === 1
            ? new Response(JSON.stringify({ error: 'temporary outage' }), { status: 503 })
            : new Response('[]', { status: 200 }),
        );
      }),
    );
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 0 pending' }));

    expect(await screen.findByText('Could not load requests.')).toBeTruthy();
    expect(screen.queryByText('No pending actions')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No pending actions')).toBeTruthy();
    expect(reads).toBe(2);
  });

  it('shows an empty session state and renders malformed payloads as a safe fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          item({
            sessionId: sessionB,
            sessionTitle: 'Malformed request',
            payload: { invalid: true },
          }),
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderBell(sessionA);
    fireEvent.click(await screen.findByRole('button', { name: 'Action Required, 1 pending' }));
    expect(screen.getByText('No pending actions for this session')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText(/cannot be displayed safely/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh request' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
