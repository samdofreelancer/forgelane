import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/api-client';

function waitingLabel(createdAt: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const inbox = useQuery({
    queryKey: ['action-required'],
    queryFn: apiClient.listActionRequired,
    refetchInterval: 15_000,
  });
  const count = inbox.data?.length ?? 0;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div className="notification-root" ref={root}>
      <button
        type="button"
        className="notification-trigger"
        aria-label={`Action Required, ${count} pending`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} />
        {count > 0 && <span className="notification-count">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="notification-popover" role="dialog" aria-label="Action Required">
          <header>
            <strong>Action Required</strong>
            <span>{count}</span>
          </header>
          {inbox.isPending && <p className="notification-empty">Loading requests…</p>}
          {inbox.isError && <p className="notification-error">Could not load requests.</p>}
          {inbox.data?.length === 0 && <p className="notification-empty">No pending actions</p>}
          {inbox.data?.map((item) => (
            <a
              className="notification-row"
              key={item.id}
              href={`/sessions/${item.sessionId}`}
              onClick={() => setOpen(false)}
            >
              <span className="notification-session">{item.sessionTitle}</span>
              <span className="notification-meta">
                <span>{item.kind === 'permission' ? 'Permission' : 'Decision'}</span>
                <time>{waitingLabel(item.createdAt)}</time>
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
