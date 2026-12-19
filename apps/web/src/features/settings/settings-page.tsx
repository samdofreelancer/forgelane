import { ArrowLeft, Check, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Theme, useTheme } from '../../app/theme-provider';
import { apiClient, type OpenCodeConnectionStatus } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';

const openCodeStatusKey = ['settings', 'opencode'] as const;

type OpenCodeAction =
  | { type: 'connect' }
  | { type: 'disconnect' }
  | { type: 'auto-connect'; enabled: boolean };

function openCodeStateLabel(status: OpenCodeConnectionStatus['state']): string {
  switch (status) {
    case 'initializing':
      return 'Checking OpenCode connection…';
    case 'connecting':
      return 'Connecting to OpenCode…';
    case 'connected':
      return 'OpenCode connected';
    case 'disconnecting':
      return 'Disconnecting from OpenCode…';
    case 'disconnected':
      return 'OpenCode disconnected';
    case 'error':
      return 'OpenCode connection error';
  }
}

const themes: { value: Theme; label: string; description: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', description: 'A bright workspace for daytime use.', Icon: Sun },
  {
    value: 'dark',
    label: 'Dark',
    description: 'A darker workspace for low-light environments.',
    Icon: Moon,
  },
];

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const [themeFeedback, setThemeFeedback] = useState<Theme | null>(null);
  const queryClient = useQueryClient();
  const openCodeStatus = useQuery({
    queryKey: openCodeStatusKey,
    queryFn: apiClient.getOpenCodeStatus,
    refetchInterval: 10_000,
  });
  const openCodeAction = useMutation({
    mutationFn: (action: OpenCodeAction) => {
      switch (action.type) {
        case 'connect':
          return apiClient.connectOpenCode();
        case 'disconnect':
          return apiClient.disconnectOpenCode();
        case 'auto-connect':
          return apiClient.setOpenCodeAutoConnect(action.enabled);
      }
    },
    onSuccess: (status) => {
      queryClient.setQueryData(openCodeStatusKey, status);
      void queryClient.invalidateQueries({ queryKey: openCodeStatusKey });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: openCodeStatusKey });
    },
  });
  const activeExecutions = openCodeStatus.data?.activeExecutions ?? 0;
  const openCodeActionError =
    openCodeAction.error instanceof Error ? openCodeAction.error.message : null;

  return (
    <main className="page-shell">
      <header className="topbar settings-topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <div className="topbar-actions">
          <a
            className="topbar-settings-link active mobile-only"
            href="/settings"
            aria-current="page"
          >
            Settings
          </a>
          <NotificationBell />
        </div>
      </header>
      <section className="page-content settings-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">PREFERENCES</p>
            <h1>Settings</h1>
            <p className="muted">Customize how ForgeLane looks and feels.</p>
          </div>
          <button
            className="settings-back-link"
            onClick={() => window.history.back()}
            type="button"
            aria-label="Back to previous page"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>
        <section className="settings-section panel" aria-labelledby="appearance-heading">
          <div className="settings-section-heading">
            <div>
              <h2 id="appearance-heading">Appearance</h2>
              <p className="muted">Choose the theme used across your ForgeLane workspace.</p>
            </div>
            {themeFeedback && (
              <span className="theme-feedback" key={themeFeedback} role="status">
                <Check size={14} aria-hidden="true" />
                Theme updated to {themeFeedback === 'dark' ? 'Dark' : 'Light'}
              </span>
            )}
          </div>
          <fieldset className="theme-options" aria-label="Color theme">
            {themes.map(({ value, label, description, Icon }) => (
              <button
                aria-label={`${label} theme`}
                aria-pressed={theme === value}
                className={`theme-option${theme === value ? ' selected' : ''}`}
                key={value}
                onClick={() => {
                  setTheme(value);
                  setThemeFeedback(value);
                }}
                type="button"
              >
                <span className="theme-option-icon">
                  <Icon size={20} />
                </span>
                <span className="theme-option-copy">
                  <strong>{label}</strong>
                  <small>{description}</small>
                </span>
                <span className="theme-option-check" aria-hidden="true">
                  {theme === value && <Check size={16} />}
                </span>
              </button>
            ))}
          </fieldset>
        </section>
        <section className="settings-section panel" aria-labelledby="opencode-heading">
          <div className="settings-section-heading">
            <div>
              <h2 id="opencode-heading">OpenCode integration</h2>
              <p className="muted">
                Connect ForgeLane to the shared OpenCode service used by your Agent Host.
              </p>
            </div>
          </div>
          {openCodeStatus.isPending && <p className="state-panel">Checking Agent Host…</p>}
          {openCodeStatus.isError && (
            <div className="state-panel error-panel" role="alert">
              <p>Could not reach Agent Host. OpenCode connection controls are unavailable.</p>
              <p>{openCodeStatus.error.message}</p>
              <button
                className="button button-quiet"
                type="button"
                onClick={() => void openCodeStatus.refetch()}
              >
                Retry
              </button>
            </div>
          )}
          {openCodeStatus.data && (
            <>
              <div
                className="connection-state"
                role="status"
                aria-label={openCodeStateLabel(openCodeStatus.data.state)}
              >
                <i
                  className={openCodeStatus.data.state === 'connected' ? 'online' : ''}
                  aria-hidden="true"
                />
                <span>{openCodeStateLabel(openCodeStatus.data.state)}</span>
                {openCodeStatus.data.version && (
                  <span>· v{openCodeStatus.data.version}</span>
                )}
              </div>
              {openCodeStatus.data.message && (
                <p className="error-text" role="alert">
                  {openCodeStatus.data.message}
                </p>
              )}
              <label className="settings-autoconnect-toggle">
                <input
                  aria-label="Auto-connect to OpenCode"
                  type="checkbox"
                  checked={openCodeStatus.data.autoConnect === true}
                  disabled={
                    openCodeAction.isPending ||
                    ['initializing', 'connecting', 'disconnecting'].includes(
                      openCodeStatus.data.state,
                    ) ||
                    (openCodeStatus.data.autoConnect === true && activeExecutions > 0)
                  }
                  onChange={(event) => {
                    openCodeAction.reset();
                    openCodeAction.mutate({
                      type: 'auto-connect',
                      enabled: event.currentTarget.checked,
                    });
                  }}
                />
                <span>
                  <strong>Auto-connect on Agent Host startup</strong>
                  <small>
                    Turning this on connects now and on restart; turning it off disconnects ForgeLane.
                  </small>
                </span>
              </label>
              {activeExecutions > 0 && (
                <p className="muted" role="status">
                  Disconnect is unavailable while {activeExecutions}{' '}
                  {activeExecutions === 1 ? 'execution is' : 'executions are'} starting or running.
                </p>
              )}
              <div className="settings-actions">
                <button
                  className="button button-primary"
                  type="button"
                  disabled={
                    openCodeAction.isPending ||
                    ['connected', 'connecting', 'disconnecting'].includes(openCodeStatus.data.state)
                  }
                  onClick={() => {
                    openCodeAction.reset();
                    openCodeAction.mutate({ type: 'connect' });
                  }}
                >
                  {openCodeAction.isPending && openCodeAction.variables?.type === 'connect'
                    ? 'Connecting…'
                    : 'Connect'}
                </button>
                <button
                  className="button button-quiet"
                  type="button"
                  disabled={
                    openCodeAction.isPending ||
                    ['initializing', 'connecting', 'disconnecting', 'disconnected'].includes(
                      openCodeStatus.data.state,
                    ) ||
                    activeExecutions > 0
                  }
                  onClick={() => {
                    openCodeAction.reset();
                    openCodeAction.mutate({ type: 'disconnect' });
                  }}
                >
                  {openCodeAction.isPending && openCodeAction.variables?.type === 'disconnect'
                    ? 'Disconnecting…'
                    : 'Disconnect'}
                </button>
              </div>
              {openCodeActionError && (
                <p className="error-text" role="alert">
                  {openCodeActionError}
                </p>
              )}
            </>
          )}
        </section>
      </section>
    </main>
  );
}
