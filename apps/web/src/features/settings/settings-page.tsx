import { ArrowLeft, Check, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { type Theme, useTheme } from '../../app/theme-provider';
import { NotificationBell } from '../action-required/notification-bell';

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
      </section>
    </main>
  );
}
