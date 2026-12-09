// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationBell } from './notification-bell';

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('Action Required notification bell', () => {
  it('shows the pending count, links directly to the session, and closes on outside click', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            {
              id: '55555555-5555-4555-8555-555555555555',
              sessionId: '44444444-4444-4444-8444-444444444444',
              sessionTitle: 'Implement auth',
              kind: 'permission',
              title: 'bash',
              createdAt: new Date(Date.now() - 120_000).toISOString(),
            },
          ]),
          { status: 200 },
        ),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <NotificationBell />
      </QueryClientProvider>,
    );

    const bell = await screen.findByRole('button', { name: 'Action Required, 1 pending' });
    expect(bell.textContent).toContain('1');
    fireEvent.click(bell);

    const row = await screen.findByRole('link', { name: /Implement auth Permission 2m/ });
    expect(row.getAttribute('href')).toBe('/sessions/44444444-4444-4444-8444-444444444444');
    expect(screen.getByRole('dialog', { name: 'Action Required' })).toBeTruthy();

    fireEvent.pointerDown(document.body);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Action Required' })).toBeNull(),
    );
  });
});
