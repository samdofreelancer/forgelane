// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../app/theme-provider';
import { apiClient } from '../../lib/api-client';
import { SettingsPage } from './settings-page';

vi.mock('../action-required/notification-bell', () => ({ NotificationBell: () => null }));

const apiMocks = vi.hoisted(() => ({
  getOpenCodeStatus: vi.fn(),
  connectOpenCode: vi.fn(),
  disconnectOpenCode: vi.fn(),
  setOpenCodeAutoConnect: vi.fn(),
}));

vi.mock('../../lib/api-client', () => ({ apiClient: apiMocks }));

function renderSettings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <SettingsPage />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('SettingsPage appearance', () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    window.localStorage.clear();
    apiMocks.getOpenCodeStatus.mockResolvedValue({
      state: 'connected',
      autoConnect: true,
      version: '2.4.5',
      activeExecutions: 0,
    });
    apiMocks.connectOpenCode.mockResolvedValue({
      state: 'connected',
      autoConnect: true,
      version: '2.4.5',
      activeExecutions: 0,
    });
    apiMocks.disconnectOpenCode.mockResolvedValue({
      state: 'disconnected',
      autoConnect: false,
      activeExecutions: 0,
    });
    apiMocks.setOpenCodeAutoConnect.mockResolvedValue({
      state: 'disconnected',
      autoConnect: false,
      activeExecutions: 0,
    });
  });

  it('switches between light and dark themes and persists the choice', () => {
    renderSettings();
    expect(screen.getByRole('button', { name: 'Light theme' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(screen.getByRole('button', { name: 'Dark theme' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(window.localStorage.getItem('forgelane-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Light theme' }));
    expect(screen.getByRole('button', { name: 'Light theme' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(window.localStorage.getItem('forgelane-theme')).toBe('light');
  });

  it('restores the saved theme on mount', () => {
    window.localStorage.setItem('forgelane-theme', 'dark');
    renderSettings();
    expect(screen.getByRole('button', { name: 'Dark theme' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('returns to the previously visited page', () => {
    renderSettings();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /back to previous page/i }));
    expect(back).toHaveBeenCalledOnce();
    back.mockRestore();
  });

  it('shows connection status and blocks disconnect while executions are active', async () => {
    apiMocks.getOpenCodeStatus.mockResolvedValue({
      state: 'connected',
      autoConnect: true,
      version: '2.4.5',
      activeExecutions: 2,
    });
    renderSettings();

    expect(await screen.findByText('OpenCode connected')).toBeTruthy();
    expect(screen.getByText('· v2.4.5')).toBeTruthy();
    expect(
      screen.getByText('Disconnect is unavailable while 2 executions are starting or running.'),
    ).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Disconnect' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('disconnects and turns off auto-connect', async () => {
    apiMocks.getOpenCodeStatus
      .mockResolvedValueOnce({
        state: 'connected',
        autoConnect: true,
        version: '2.4.5',
        activeExecutions: 0,
      })
      .mockResolvedValueOnce({
        state: 'disconnected',
        autoConnect: false,
        activeExecutions: 0,
      });
    renderSettings();
    await screen.findByText('OpenCode connected');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(apiClient.disconnectOpenCode).toHaveBeenCalledOnce());
    expect(await screen.findByText('OpenCode disconnected')).toBeTruthy();
  });

  it('turns off auto-connect through the persistent Host preference', async () => {
    renderSettings();
    await screen.findByText('OpenCode connected');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Auto-connect to OpenCode' }));

    await waitFor(() =>
      expect(apiClient.setOpenCodeAutoConnect).toHaveBeenCalledWith(false),
    );
  });

  it('surfaces Agent Host reachability errors with a retry action', async () => {
    apiMocks.getOpenCodeStatus.mockRejectedValue(new Error('Host unavailable'));
    renderSettings();

    expect(await screen.findByText(/Could not reach Agent Host/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
