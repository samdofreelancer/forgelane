// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../app/theme-provider';
import { SettingsPage } from './settings-page';

vi.mock('../action-required/notification-bell', () => ({ NotificationBell: () => null }));

function renderSettings() {
  const queryClient = new QueryClient();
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
  beforeEach(() => window.localStorage.clear());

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
});
