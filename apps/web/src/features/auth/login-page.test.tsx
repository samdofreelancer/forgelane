// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from './login-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('login page', () => {
  it('exchanges the server token for an HttpOnly session through the API', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ authenticated: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <LoginPage />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/server access token/i), {
      target: { value: 'server-token-123456789012345678901234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /connect/i }));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/session',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ token: 'server-token-123456789012345678901234' }),
      }),
    );
  });

  it('shows an authentication error without exposing the submitted token', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 401 }),
        ),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <LoginPage />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/server access token/i), {
      target: { value: 'server-token-123456789012345678901234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /connect/i }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/server-token-123456789012345678901234/)).toBeNull();
  });
});
