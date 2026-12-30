import { useQuery } from '@tanstack/react-query';
import { useLocation, useRouterState } from '@tanstack/react-router';
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  Circle,
  Command,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type ActionRequiredItem, apiClient, type Task } from '../lib/api-client';

type SidebarMode = 'expanded' | 'rail';
type AgentFilter = 'actionable' | 'all';
const SIDEBAR_MODE_KEY = 'forgélane.sidebar.mode';
const RECENT_EXPANDED_KEY = 'forgélane.sidebar.recentExpanded';
const AGENT_FILTER_KEY = 'forgélane.sidebar.agentFilter';

function readPreference<T>(key: string, fallback: T, parse: (value: string | null) => T): T {
  try {
    return parse(window.localStorage.getItem(key));
  } catch {
    return fallback;
  }
}
function writePreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Keep the in-memory preference. */
  }
}

function SidebarHeader({
  mode,
  onToggle,
  projects,
  activeProjectId,
}: {
  mode: SidebarMode;
  onToggle: () => void;
  projects: Array<{ id: string; name: string }>;
  activeProjectId: string | undefined;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const activeProject = projects.find((project) => project.id === activeProjectId);
  return (
    <header className="fl-sidebar-header">
      <a className="fl-sidebar-brand" href="/" title="ForgeLane workspace">
        <span className="fl-sidebar-brand-mark">
          <Activity size={17} />
        </span>
        {mode === 'expanded' && <span>ForgeLane</span>}
      </a>
      {mode === 'expanded' && (
        <div className="fl-project-switcher-wrap">
          <button
            type="button"
            className="fl-project-switcher"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((open) => !open)}
          >
            <FolderKanban size={15} />
            <span>{activeProject?.name ?? 'Select project'}</span>
            <ChevronDown size={14} />
          </button>
          {switcherOpen && (
            <div className="fl-project-switcher-menu" role="menu">
              {projects.map((project) => (
                <a
                  role="menuitem"
                  key={project.id}
                  href={`/projects/${project.id}/board`}
                  onClick={() => setSwitcherOpen(false)}
                >
                  {project.name}
                  {project.id === activeProjectId ? ' · Current' : ''}
                </a>
              ))}
              <a role="menuitem" href="/projects" onClick={() => setSwitcherOpen(false)}>
                All projects
              </a>
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        className="task-sidebar-toggle"
        onClick={onToggle}
        aria-label={mode === 'rail' ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={mode === 'expanded'}
        title={mode === 'rail' ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {mode === 'rail' ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
      </button>
    </header>
  );
}

function NavSection({
  mode,
  pathname,
  activeProjectId,
}: {
  mode: SidebarMode;
  pathname: string;
  activeProjectId: string | undefined;
}) {
  const links = [
    {
      label: 'Workspace',
      href: '/',
      icon: <LayoutDashboard size={17} />,
      active: pathname === '/',
    },
    ...(activeProjectId
      ? [
          {
            label: 'Project board',
            href: `/projects/${activeProjectId}/board`,
            icon: <FolderKanban size={17} />,
            active: pathname.startsWith('/projects/') && pathname.includes('/board'),
          },
        ]
      : []),
  ];
  return (
    <nav className="fl-sidebar-nav" aria-label="Primary navigation">
      {links.map((link) => (
        <a
          key={link.label}
          href={link.href}
          className={`fl-sidebar-nav-link${link.active ? ' active' : ''}`}
          title={link.label}
          aria-current={link.active ? 'page' : undefined}
        >
          {link.icon}
          {mode === 'expanded' && <span>{link.label}</span>}
        </a>
      ))}
    </nav>
  );
}

function AgentQueueSection({
  mode,
  tasks,
  actionItems,
  sessionByTask,
  filter,
  onFilterChange,
}: {
  mode: SidebarMode;
  tasks: Task[];
  actionItems: ActionRequiredItem[];
  sessionByTask: Map<string, { id: string; status: string }>;
  filter: AgentFilter;
  onFilterChange: (filter: AgentFilter) => void;
}) {
  const approvalBySession = new Map<string, ActionRequiredItem[]>();
  for (const item of actionItems)
    approvalBySession.set(item.sessionId, [...(approvalBySession.get(item.sessionId) ?? []), item]);
  const queue = tasks
    .flatMap((task) => {
      const session = sessionByTask.get(task.id);
      if (!session) return [];
      const approvals = approvalBySession.get(session.id) ?? [];
      const status = approvals.length ? 'waiting_approval' : session.status;
      if (
        filter === 'actionable' &&
        !['waiting_approval', 'running', 'starting', 'failed', 'error', 'session_error'].includes(
          status,
        )
      )
        return [];
      return [
        {
          task,
          session,
          status,
          approvalCount: approvals.length,
          createdAt: approvals[0]?.createdAt ?? task.updatedAt.toISOString(),
        },
      ];
    })
    .sort((a, b) => {
      const rank = (status: string) =>
        status === 'waiting_approval' ? 0 : status === 'running' || status === 'starting' ? 1 : 2;
      return rank(a.status) - rank(b.status) || Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  const visible = (
    filter === 'all' ? queue : queue.filter((item) => item.status !== 'failed')
  ).slice(0, 4);
  const isEmpty = visible.length === 0;
  if (isEmpty && mode === 'rail') return null;
  return (
    <section className="fl-sidebar-section fl-agent-queue">
      {mode === 'expanded' && (
        <div className={`fl-sidebar-section-heading${isEmpty ? ' is-empty' : ''}`}>
          <span>{isEmpty ? 'Agent queue · No actionable sessions' : 'Agent queue'}</span>
          <fieldset
            className="fl-agent-filter"
            aria-label="Agent queue filter"
            style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
          >
            {!isEmpty && (
              <>
                <button
                  type="button"
                  aria-pressed={filter === 'actionable'}
                  onClick={() => onFilterChange('actionable')}
                >
                  Active
                </button>
                <button
                  type="button"
                  aria-pressed={filter === 'all'}
                  onClick={() => onFilterChange('all')}
                >
                  All
                </button>
              </>
            )}
          </fieldset>
        </div>
      )}
      {visible.map((item) => {
        const waiting = item.status === 'waiting_approval';
        const failed = ['failed', 'error', 'session_error'].includes(item.status);
        const running = ['running', 'starting'].includes(item.status);
        const statusLabel = waiting
          ? 'Waiting for approval'
          : failed
            ? 'Failed'
            : running
              ? 'Running'
              : item.status.replaceAll('_', ' ');
        return (
          <a
            className="fl-agent-queue-item"
            key={item.session.id}
            href={`/sessions/${item.session.id}${waiting ? '#approvals' : ''}`}
            title={`${item.task.title} · ${statusLabel}`}
          >
            <span
              className={`fl-agent-state-dot ${waiting ? 'waiting' : failed ? 'failed' : running ? 'running' : ''}`}
            />
            {mode === 'expanded' && (
              <span className="fl-agent-queue-copy">
                <strong>{item.task.title}</strong>
                <small>
                  {waiting
                    ? `Waiting for approval${item.approvalCount > 1 ? ` · ${item.approvalCount}` : ''}`
                    : statusLabel}
                </small>
              </span>
            )}
            {mode === 'expanded' && waiting && <ShieldCheck size={14} />}
          </a>
        );
      })}
    </section>
  );
}

function RecentTasksAccordion({
  mode,
  expanded,
  onToggle,
  tasks,
  loading,
  error,
  taskId,
}: {
  mode: SidebarMode;
  expanded: boolean;
  onToggle: () => void;
  tasks: Task[];
  loading: boolean;
  error: boolean;
  taskId: string | undefined;
}) {
  if (mode === 'rail') return null;
  const ordered = [...tasks]
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 12);
  return (
    <section className="fl-recent-section">
      <button
        type="button"
        className="fl-recent-toggle"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <ListTodo size={15} />
        <span>Recent tasks</span>
        <small>{tasks.length}</small>
        <ChevronDown size={14} />
      </button>
      {expanded && (
        <nav className="fl-recent-list" aria-label="Recent tasks">
          {loading && <p className="fl-sidebar-empty">Loading tasks…</p>}
          {error && <p className="fl-sidebar-empty">Could not load recent tasks</p>}
          {!loading && !error && ordered.length === 0 && (
            <p className="fl-sidebar-empty">No recent tasks</p>
          )}
          {ordered.map((task) => (
            <a
              key={task.id}
              href={`/tasks/${task.id}`}
              className={`fl-recent-task${task.id === taskId ? ' active' : ''}`}
              aria-current={task.id === taskId ? 'page' : undefined}
              title={`${task.title} · ${task.status}`}
            >
              <span className={`fl-task-status-dot status-${task.status}`} />
              <span>{task.title}</span>
            </a>
          ))}
        </nav>
      )}
    </section>
  );
}

function SidebarFooter({
  mode,
  pathname,
  connection,
  onSearch,
}: {
  mode: SidebarMode;
  pathname: string;
  connection: string;
  onSearch: () => void;
}) {
  return (
    <footer className="fl-sidebar-footer">
      <button
        type="button"
        className="fl-sidebar-footer-link"
        onClick={onSearch}
        title="Quick search (Ctrl+K)"
      >
        <Search size={16} />
        {mode === 'expanded' && (
          <>
            <span>Quick search</span>
            <kbd>⌘K</kbd>
          </>
        )}
      </button>
      <a
        href="/projects"
        className={`fl-sidebar-footer-link${pathname === '/projects' ? ' active' : ''}`}
        title="All projects"
      >
        <ArrowLeft size={16} />
        {mode === 'expanded' && <span>All projects</span>}
      </a>
      <a
        href="/settings"
        className={`fl-sidebar-footer-link${pathname === '/settings' ? ' active' : ''}`}
        title="Settings"
      >
        <Settings size={16} />
        {mode === 'expanded' && <span>Settings</span>}
      </a>
      <div className="fl-sidebar-connection" title={`OpenCode: ${connection}`}>
        <span className={`fl-connection-dot ${connection === 'connected' ? 'connected' : ''}`} />
        {mode === 'expanded' && <span>OpenCode · {connection}</span>}
      </div>
    </footer>
  );
}

function SidebarShell({
  mode,
  mobileOpen,
  children,
}: {
  mode: SidebarMode;
  mobileOpen: boolean;
  children: ReactNode;
}) {
  return (
    <aside
      className={`task-navigation-sidebar fl-sidebar-shell${mobileOpen ? ' mobile-open' : ''}`}
      data-mode={mode}
      aria-label="Workspace navigation"
    >
      {children}
    </aside>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const pathname = location.pathname;
  const isNavigating = useRouterState({ select: (state) => state.status === 'pending' });
  const [mode, setMode] = useState<SidebarMode>(() =>
    readPreference(SIDEBAR_MODE_KEY, 'expanded', (v) => (v === 'rail' ? 'rail' : 'expanded')),
  );
  const [recentExpanded, setRecentExpanded] = useState(() =>
    readPreference(RECENT_EXPANDED_KEY, false, (v) => v === 'true'),
  );
  const [agentFilter, setAgentFilter] = useState<AgentFilter>(() =>
    readPreference(AGENT_FILTER_KEY, 'actionable', (v) => (v === 'all' ? 'all' : 'actionable')),
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const mobileSidebarTriggerRef = useRef<HTMLButtonElement>(null);
  const taskId = pathname.match(/^\/tasks\/([^/]+)/)?.[1];
  const [taskTabsTarget, setTaskTabsTarget] = useState<HTMLElement | null>(null);
  const routeProjectId = pathname.match(/^\/projects\/([^/]+)\/board/)?.[1];
  const task = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => apiClient.getTask(taskId ?? ''),
    enabled: Boolean(taskId),
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: apiClient.listProjects });
  const activeProjectId = routeProjectId ?? task.data?.projectId ?? projects.data?.[0]?.id;
  const queueTasks = useQuery({
    queryKey: ['tasks', activeProjectId],
    queryFn: () => apiClient.listTasks(activeProjectId ?? ''),
    enabled: Boolean(activeProjectId),
    refetchInterval: 15_000,
  });
  const actionItems = useQuery({
    queryKey: ['action-required'],
    queryFn: apiClient.listActionRequired,
    refetchInterval: 15_000,
  });
  const connection = useQuery({
    queryKey: ['opencode-connection'],
    queryFn: apiClient.getOpenCodeStatus,
    refetchInterval: 30_000,
    retry: false,
  });
  const agentTasks = (queueTasks.data ?? []).filter(
    (item) =>
      item.currentExecutionId &&
      (agentFilter === 'all' || (item.status !== 'done' && item.status !== 'open')),
  );
  const sessions = useQuery({
    queryKey: ['sidebar-agent-sessions', agentTasks.map((item) => item.id).join(',')],
    queryFn: async () => {
      const entries = await Promise.all(
        agentTasks.map(async (item) => {
          try {
            const current = await apiClient.getTaskSession(item.id);
            return current?.session?.id
              ? ([item.id, { id: current.session.id, status: current.execution.status }] as const)
              : null;
          } catch {
            return null;
          }
        }),
      );
      return new Map(entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
    },
    enabled: agentTasks.length > 0,
    refetchInterval: 10_000,
  });
  useEffect(() => {
    writePreference(SIDEBAR_MODE_KEY, mode);
  }, [mode]);
  useEffect(() => {
    writePreference(RECENT_EXPANDED_KEY, String(recentExpanded));
  }, [recentExpanded]);
  useEffect(() => {
    writePreference(AGENT_FILTER_KEY, agentFilter);
  }, [agentFilter]);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1024px)');
    const apply = () => {
      if (media.matches) setMode('rail');
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  useEffect(() => {
    if (taskId) setMode('rail');
  }, [taskId]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
        setRecentExpanded(true);
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false);
        setMobileSidebarOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    if (!paletteOpen) return;
    const input = document.getElementById('fl-command-search');
    input?.focus();
  }, [paletteOpen]);
  useEffect(() => {
    if (!taskId) {
      setTaskTabsTarget(null);
      return;
    }
    const findTaskTabs = () => {
      const target = document.getElementById('task-mobile-tabs');
      if (!target) return false;
      setTaskTabsTarget(target);
      return true;
    };
    if (findTaskTabs()) return;
    const observer = new MutationObserver(() => {
      if (findTaskTabs()) observer.disconnect();
    });
    observer.observe(document.querySelector('.app-shell-main') ?? document.body, {
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [taskId]);
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileSidebarOpen(false);
      mobileSidebarTriggerRef.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [mobileSidebarOpen]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Close the mobile sidebar on every route change.
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  const recentTasks = queueTasks.data ?? [];
  const paletteTasks = recentTasks
    .filter((item) => item.title.toLowerCase().includes(paletteQuery.toLowerCase()))
    .slice(0, 8);
  const openSearch = () => {
    setPaletteOpen(true);
    setRecentExpanded(true);
  };
  const setFilter = (value: AgentFilter) => setAgentFilter(value);

  return (
    <div className={`app-shell${mode === 'rail' ? ' sidebar-collapsed' : ''}`}>
      {mobileSidebarOpen && (
        <button
          type="button"
          className="task-sidebar-backdrop"
          aria-label="Close workspace navigation"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}
      <SidebarShell mode={mode} mobileOpen={mobileSidebarOpen}>
        <SidebarHeader
          mode={mode}
          onToggle={() => setMode((value) => (value === 'rail' ? 'expanded' : 'rail'))}
          projects={projects.data ?? []}
          activeProjectId={activeProjectId}
        />
        <div className="fl-sidebar-scroll-region">
          <NavSection mode={mode} pathname={pathname} activeProjectId={activeProjectId} />
          <AgentQueueSection
            mode={mode}
            tasks={recentTasks}
            actionItems={actionItems.data ?? []}
            sessionByTask={sessions.data ?? new Map()}
            filter={agentFilter}
            onFilterChange={setFilter}
          />
          <RecentTasksAccordion
            mode={mode}
            expanded={recentExpanded}
            onToggle={() => setRecentExpanded((value) => !value)}
            tasks={recentTasks}
            loading={queueTasks.isPending}
            error={queueTasks.isError}
            taskId={taskId}
          />
        </div>
        <SidebarFooter
          mode={mode}
          pathname={pathname}
          connection={connection.data?.state ?? 'unavailable'}
          onSearch={openSearch}
        />
      </SidebarShell>
      <div className="app-shell-main" aria-busy={isNavigating}>
        {taskId && taskTabsTarget
          ? createPortal(
              <button
                type="button"
                className="task-sidebar-mobile-trigger task-mobile-tabs-sidebar-toggle"
                ref={mobileSidebarTriggerRef}
                aria-label="Open workspace navigation"
                aria-expanded={mobileSidebarOpen}
                onClick={() => setMobileSidebarOpen(true)}
              >
                <PanelLeftOpen size={18} />
              </button>,
              taskTabsTarget,
            )
          : !taskId && (
              <button
                type="button"
                className="task-sidebar-mobile-trigger"
                ref={mobileSidebarTriggerRef}
                aria-label="Open workspace navigation"
                aria-expanded={mobileSidebarOpen}
                onClick={() => setMobileSidebarOpen(true)}
              >
                <PanelLeftOpen size={18} />
              </button>
            )}
        <div className="app-route-progress" data-visible={isNavigating} aria-hidden="true" />
        <div className="app-route-transition" key={location.pathname}>
          {children}
        </div>
      </div>
      {paletteOpen && (
        <section
          className="fl-command-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick search"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPaletteOpen(false);
          }}
        >
          <div className="fl-command-palette">
            <div className="fl-command-input-wrap">
              <Search size={17} />
              <input
                id="fl-command-search"
                value={paletteQuery}
                onChange={(event) => setPaletteQuery(event.target.value)}
                placeholder="Search tasks…"
              />
              <button type="button" aria-label="Close search" onClick={() => setPaletteOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="fl-command-results">
              <a href="/" onClick={() => setPaletteOpen(false)}>
                <LayoutDashboard size={15} />
                Workspace
              </a>
              <a href="/projects" onClick={() => setPaletteOpen(false)}>
                <FolderKanban size={15} />
                All projects
              </a>
              {paletteTasks.map((item) => (
                <a key={item.id} href={`/tasks/${item.id}`} onClick={() => setPaletteOpen(false)}>
                  <Circle size={14} />
                  {item.title}
                </a>
              ))}
              {paletteTasks.length === 0 && paletteQuery && <p>No matching tasks</p>}
            </div>
            <small>
              <Command size={12} /> Ctrl+K / ⌘K to open · Esc to close
            </small>
          </div>
        </section>
      )}
    </div>
  );
}
