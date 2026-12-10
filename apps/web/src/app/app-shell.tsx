import { useQuery } from '@tanstack/react-query';
import { useLocation, useRouterState } from '@tanstack/react-router';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Circle,
  LayoutDashboard,
  ListTodo,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { apiClient } from '../lib/api-client';

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isNavigating = useRouterState({ select: (state) => state.status === 'pending' });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('forgelane:sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const taskId = location.pathname.match(/^\/tasks\/([^/]+)/)?.[1];
  const routeProjectId = location.pathname.match(/^\/projects\/([^/]+)\/board/)?.[1];
  const task = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => apiClient.getTask(taskId ?? ''),
    enabled: Boolean(taskId),
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: apiClient.listProjects });
  const actionRequired = useQuery({
    queryKey: ['action-required'],
    queryFn: apiClient.listActionRequired,
    refetchInterval: 15_000,
  });
  const activeProjectId = routeProjectId ?? task.data?.projectId ?? projects.data?.[0]?.id;
  const projectTasks = useQuery({
    queryKey: ['tasks', activeProjectId],
    queryFn: () => apiClient.listTasks(activeProjectId ?? ''),
    enabled: Boolean(activeProjectId),
  });
  const recentTasks = (projectTasks.data ?? []).slice().sort((a, b) => {
    const priority = (status: string) =>
      status === 'review' ? 0 : status === 'in_progress' ? 1 : 2;
    return priority(a.status) - priority(b.status) || b.updatedAt.getTime() - a.updatedAt.getTime();
  });
  const visibleTasks = recentTasks.slice(0, 6);
  const updateSidebarCollapsed = (collapsed: boolean) => {
    setSidebarCollapsed(collapsed);
    try {
      window.localStorage.setItem('forgelane:sidebar-collapsed', String(collapsed));
    } catch {
      // Storage may be unavailable; retain the in-memory preference for this visit.
    }
  };
  const activeTask = taskId ? recentTasks.find((item) => item.id === taskId) : undefined;
  if (activeTask && !visibleTasks.some((item) => item.id === activeTask.id)) {
    visibleTasks[visibleTasks.length - 1] = activeTask;
  }

  return (
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      {mobileSidebarOpen && (
        <button
          type="button"
          className="task-sidebar-backdrop"
          aria-label="Close workspace navigation"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}
      <aside
        className={`task-navigation-sidebar${mobileSidebarOpen ? ' mobile-open' : ''}`}
        aria-label="Workspace navigation"
      >
        <div className="task-sidebar-heading">
          <span className="task-sidebar-brand-icon">
            <LayoutDashboard size={17} />
          </span>
          {!sidebarCollapsed && <span className="task-sidebar-workspace-name">Workspace</span>}
          <button
            className="task-sidebar-toggle"
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => updateSidebarCollapsed(!sidebarCollapsed)}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        {activeProjectId && (
          <a
            className={`task-sidebar-board-link${routeProjectId ? ' active' : ''}`}
            href={`/projects/${activeProjectId}/board`}
            title="Project board"
            aria-current={routeProjectId ? 'page' : undefined}
          >
            <LayoutDashboard size={17} />
            {!sidebarCollapsed && <span>Project board</span>}
          </a>
        )}
        <div className="task-sidebar-divider" />
        <div className="task-sidebar-section-heading">
          <Bell size={15} />
          {!sidebarCollapsed && <span>Action Required</span>}
          {!sidebarCollapsed && (actionRequired.data?.length ?? 0) > 0 && (
            <small className="task-sidebar-task-count">{actionRequired.data?.length}</small>
          )}
        </div>
        <nav
          className="task-sidebar-task-list task-sidebar-action-list"
          aria-label="Action Required"
        >
          {actionRequired.data?.map((item) => (
            <a
              className="task-sidebar-task"
              href={`/sessions/${item.sessionId}`}
              key={item.id}
              title={`${item.sessionTitle} · ${item.kind}`}
            >
              <Bell size={15} />
              {!sidebarCollapsed && (
                <span className="task-sidebar-task-copy">
                  <strong>{item.sessionTitle}</strong>
                  <small>
                    {item.kind === 'permission' ? 'Permission required' : 'Decision required'}
                  </small>
                </span>
              )}
            </a>
          ))}
          {actionRequired.isSuccess && actionRequired.data.length === 0 && !sidebarCollapsed && (
            <p className="task-sidebar-hint">No pending actions</p>
          )}
        </nav>
        <div className="task-sidebar-divider" />
        <div className="task-sidebar-section-heading">
          <ListTodo size={15} />
          {!sidebarCollapsed && <span>Recent tasks</span>}
          {!sidebarCollapsed && recentTasks.length > 0 && (
            <small className="task-sidebar-task-count">
              {visibleTasks.length}/{recentTasks.length}
            </small>
          )}
        </div>
        <nav className="task-sidebar-task-list" aria-label="Recent tasks">
          {visibleTasks.map((item) => {
            const StatusIcon =
              item.status === 'review'
                ? ShieldCheck
                : item.status === 'in_progress'
                  ? Sparkles
                  : item.status === 'monitoring'
                    ? Radio
                    : item.status === 'done'
                      ? CheckCircle2
                      : Circle;
            const isActive = item.id === taskId;
            return (
              <a
                className={`task-sidebar-task${isActive ? ' active' : ''}`}
                href={`/tasks/${item.id}`}
                key={item.id}
                title={`${item.title} · ${item.status.replace('_', ' ')}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <StatusIcon size={15} />
                {!sidebarCollapsed && (
                  <span className="task-sidebar-task-copy">
                    <strong>{item.title}</strong>
                    <small>{item.status.replace('_', ' ')}</small>
                  </span>
                )}
              </a>
            );
          })}
          {projectTasks.isPending && !sidebarCollapsed && (
            <p className="task-sidebar-hint">Loading tasks…</p>
          )}
          {projectTasks.isSuccess && projectTasks.data.length === 0 && !sidebarCollapsed && (
            <p className="task-sidebar-hint">No tasks yet</p>
          )}
        </nav>
        <a
          className={`task-sidebar-all-projects${location.pathname === '/projects' ? ' active' : ''}`}
          href="/projects"
          title="All projects"
          aria-current={location.pathname === '/projects' ? 'page' : undefined}
        >
          <ArrowLeft size={16} />
          {!sidebarCollapsed && <span>All projects</span>}
        </a>
        <a
          className={`task-sidebar-settings${location.pathname === '/settings' ? ' active' : ''}`}
          href="/settings"
          title="Settings"
          aria-current={location.pathname === '/settings' ? 'page' : undefined}
        >
          <span aria-hidden="true">⚙</span>
          {!sidebarCollapsed && <span>Settings</span>}
        </a>
      </aside>
      <div className="app-shell-main" aria-busy={isNavigating}>
        <button
          type="button"
          className="task-sidebar-mobile-trigger"
          aria-label="Open workspace navigation"
          aria-expanded={mobileSidebarOpen}
          onClick={() => setMobileSidebarOpen(true)}
        >
          <PanelLeftOpen size={18} />
        </button>
        <div className="app-route-progress" data-visible={isNavigating} aria-hidden="true" />
        <div className="app-route-transition" key={location.pathname}>
          {children}
        </div>
      </div>
    </div>
  );
}
