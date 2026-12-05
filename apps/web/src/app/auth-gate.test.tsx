// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from './auth-gate';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('authentication gate', () => {
  it('shows the login screen when there is no authenticated browser session', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ authenticated: false }), { status: 200 })),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthGate>
          <div>Protected board</div>
        </AuthGate>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Welcome to ForgeLane' })).toBeTruthy();
    expect(screen.queryByText('Protected board')).toBeNull();
  });

  it('renders protected routes only after session verification', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ authenticated: true }), { status: 200 })),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AuthGate>
          <div>Protected board</div>
        </AuthGate>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Protected board')).toBeTruthy();
  });
});
