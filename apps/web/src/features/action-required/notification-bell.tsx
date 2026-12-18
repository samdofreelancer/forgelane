import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ActionRequiredItem, apiClient } from '../../lib/api-client';
import { ApprovalCard } from './approval-card';

function waitingLabel(createdAt: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function groupBySession(items: ActionRequiredItem[]) {
  const groups = new Map<
    string,
    { sessionId: string; title: string; items: ActionRequiredItem[]; newest: number }
  >();
  for (const item of items) {
    const group = groups.get(item.sessionId) ?? {
      sessionId: item.sessionId,
      title: item.sessionTitle,
      items: [],
      newest: 0,
    };
    group.items.push(item);
    group.newest = Math.max(group.newest, new Date(item.createdAt).getTime());
    groups.set(item.sessionId, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      items: group.items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    }))
    .sort((a, b) => b.newest - a.newest);
}

function isRenderablePayload(item: ActionRequiredItem): boolean {
  if (typeof item.payload !== 'object' || item.payload === null) return false;
  const data = Reflect.get(item.payload, 'data');
  if (typeof data !== 'object' || data === null) return false;
  if (item.kind === 'permission') {
    const resources = Reflect.get(data, 'resources');
    return Array.isArray(resources) && resources.every((resource) => typeof resource === 'string');
  }
  const form = Reflect.get(data, 'form');
  if (typeof form !== 'object' || form === null) return false;
  const fields = Reflect.get(form, 'fields');
  return (
    Array.isArray(fields) &&
    fields.every(
      (field) =>
        typeof field === 'object' &&
        field !== null &&
        typeof Reflect.get(field, 'key') === 'string' &&
        typeof Reflect.get(field, 'type') === 'string',
    )
  );
}

export function NotificationBell({ currentSessionId }: { currentSessionId?: string }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<'session' | 'all'>(currentSessionId ? 'session' : 'all');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const queryClient = useQueryClient();
  const inbox = useQuery({
    queryKey: ['action-required'],
    queryFn: apiClient.listActionRequired,
    refetchInterval: 15_000,
  });
  const resolve = useMutation({
    mutationFn: ({ approvalId, resolution }: { approvalId: string; resolution: unknown }) =>
      apiClient.resolveApproval(approvalId, resolution),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['action-required'] });
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
  });
  const count = inbox.data?.length ?? 0;
  const visibleItems = useMemo(() => {
    const items = inbox.data ?? [];
    return scope === 'session' && currentSessionId
      ? items.filter((item) => item.sessionId === currentSessionId)
      : items;
  }, [currentSessionId, inbox.data, scope]);
  const groups = useMemo(() => groupBySession(visibleItems), [visibleItems]);
  const closePanel = useCallback(() => {
    setOpen(false);
    setScope(currentSessionId ? 'session' : 'all');
  }, [currentSessionId]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) closePanel();
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
      trigger.current?.focus();
    };
  }, [closePanel, open]);

  return (
    <div className="notification-root" ref={root}>
      <button
        type="button"
        className="notification-trigger"
        ref={trigger}
        aria-label={`Action Required, ${count} pending`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? closePanel() : setOpen(true))}
      >
        <Bell size={18} />
        {count > 0 && <span className="notification-count">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div
          className="notification-popover action-center"
          role="dialog"
          aria-label="Action Required"
          aria-modal="true"
          onKeyDown={(event) => {
            if (event.key !== 'Tab') return;
            const focusable = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
              ),
            ).filter((element) => element.getAttribute('aria-hidden') !== 'true');
            if (focusable.length === 0) {
              event.preventDefault();
              return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }}
        >
          <header className="action-center-header">
            <div>
              <strong>Action Required</strong>
              <span>{visibleItems.length} pending</span>
            </div>
            <button
              ref={closeButton}
              type="button"
              className="action-center-close"
              aria-label="Close Action Required"
              onClick={closePanel}
            >
              <X size={16} />
            </button>
          </header>
          {currentSessionId && (
            <fieldset className="action-center-scopes">
              <legend>Action scope</legend>
              <button
                type="button"
                aria-pressed={scope === 'session'}
                className={scope === 'session' ? 'active' : ''}
                onClick={() => setScope('session')}
              >
                This session
              </button>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                className={scope === 'all' ? 'active' : ''}
                onClick={() => setScope('all')}
              >
                All
              </button>
            </fieldset>
          )}
          <div className="action-center-content">
            {inbox.isPending && (
              <p className="notification-empty" role="status">
                Loading requests…
              </p>
            )}
            {inbox.isError && (
              <div className="notification-error-state">
                <p className="notification-error">Could not load requests.</p>
                <button
                  type="button"
                  className="button button-quiet button-compact"
                  onClick={() => void inbox.refetch()}
                >
                  Retry
                </button>
              </div>
            )}
            {!inbox.isPending && !inbox.isError && groups.length === 0 && (
              <p className="notification-empty">
                {scope === 'session' ? 'No pending actions for this session' : 'No pending actions'}
              </p>
            )}
            {groups.map((group) => (
              <section
                className="action-center-session"
                key={group.sessionId}
                aria-label={group.title}
              >
                <header className="action-center-session-heading">
                  <strong>{group.title}</strong>
                  <span>{group.items.length} pending</span>
                </header>
                {group.items.map((item) => (
                  <article className="action-center-item" key={item.id}>
                    <div className="action-center-item-meta">
                      <span>{item.kind === 'permission' ? 'Permission' : 'Decision'}</span>
                      <time dateTime={item.createdAt}>Waiting {waitingLabel(item.createdAt)}</time>
                    </div>
                    {isRenderablePayload(item) ? (
                      <ApprovalCard
                        approval={{
                          id: item.id,
                          kind: item.kind,
                          title: item.title,
                          payload: item.payload,
                          createdAt: item.createdAt,
                        }}
                        pending={resolve.isPending}
                        onResolve={(resolution) =>
                          resolve.mutate({ approvalId: item.id, resolution })
                        }
                      />
                    ) : (
                      <section
                        className="approval-card panel action-center-malformed"
                        role="status"
                      >
                        <strong>{item.title}</strong>
                        <p>
                          This request cannot be displayed safely. Refresh it or open the session to
                          review it.
                        </p>
                        <button
                          type="button"
                          className="button button-quiet button-compact"
                          onClick={() => void inbox.refetch()}
                        >
                          Refresh request
                        </button>
                      </section>
                    )}
                    {resolve.isError && resolve.variables?.approvalId === item.id && (
                      <div className="action-center-error" role="alert">
                        <span>Could not resolve this request: {resolve.error.message}</span>
                        <button type="button" onClick={() => resolve.mutate(resolve.variables)}>
                          Retry
                        </button>
                      </div>
                    )}
                    <a
                      className="action-center-open-session"
                      href={`/sessions/${item.sessionId}`}
                      onClick={closePanel}
                    >
                      Open session
                    </a>
                  </article>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
