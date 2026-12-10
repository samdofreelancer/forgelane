import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Circle, Clock3, Plus, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { apiClient, type Task } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
import { TaskCreateDialog } from '../tasks/task-create-dialog';

const columns = [
  { status: 'open', title: 'Open', icon: Circle },
  { status: 'in_progress', title: 'In Progress', icon: Sparkles },
  { status: 'review', title: 'Review', icon: ShieldCheck },
  { status: 'monitoring', title: 'Monitoring', icon: Radio },
  { status: 'done', title: 'Done', icon: Clock3 },
] as const;
export function BoardPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [newTask, setNewTask] = useState<Task | null>(null);
  const tasks = useQuery({
    queryKey: ['tasks', projectId],
    queryFn: () => apiClient.listTasks(projectId),
  });
  const project = useQuery({
    queryKey: ['projects'],
    queryFn: apiClient.listProjects,
    select: (items) => items.find((item) => item.id === projectId),
  });
  async function onCreated(task: Task) {
    setNewTask(task);
    await queryClient.invalidateQueries({ queryKey: ['tasks', projectId] });
    setShowCreate(false);
  }
  return (
    <main className="page-shell board-shell">
      <header className="topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <span className="topbar-caption">AI coding workspace</span>
        <div className="topbar-actions">
          <a className="topbar-settings-link mobile-only" href="/settings">
            Settings
          </a>
          <NotificationBell />
        </div>
      </header>
      <section className="board-content">
        <a className="back-link" href="/projects">
          <ArrowLeft size={15} /> All projects
        </a>
        <div className="board-heading">
          <div>
            <p className="eyebrow">PROJECT BOARD</p>
            <h1>{project.data?.name ?? 'Project board'}</h1>
            <p className="muted">Plan work, delegate to agents, and keep every decision visible.</p>
          </div>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setShowCreate(true)}
          >
            <Plus size={17} /> New task
          </button>
        </div>
        {newTask && (
          <p className="success-banner" role="status">
            Task “{newTask.title}” created in Open.
          </p>
        )}
        {tasks.isPending && <div className="state-panel">Loading board…</div>}
        {tasks.isError && (
          <div className="state-panel error-panel" role="alert">
            Could not load tasks. {tasks.error.message}
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void tasks.refetch()}
            >
              Retry
            </button>
          </div>
        )}
        {tasks.isSuccess && (
          <div className="kanban-board">
            {columns.map((column) => {
              const items = tasks.data.filter((task) => task.status === column.status);
              const Icon = column.icon;
              return (
                <section
                  className={`kanban-column kanban-column-${column.status}`}
                  key={column.status}
                  aria-label={`${column.title} tasks`}
                >
                  <header className="column-heading">
                    <h2>
                      <Icon size={15} /> {column.title}
                    </h2>
                    <span className="column-count">{items.length}</span>
                  </header>
                  <div className="task-list">
                    {items.map((task) => (
                      <a className="task-card panel" href={`/tasks/${task.id}`} key={task.id}>
                        <strong className="task-card-title">{task.title}</strong>
                        {task.description && (
                          <p className="task-card-preview">{task.description}</p>
                        )}
                        <small className="task-card-id">#{task.id.slice(0, 8)}</small>
                      </a>
                    ))}
                    {items.length === 0 && <p className="column-empty">No tasks yet</p>}
                  </div>
                  {column.status === 'open' && (
                    <button
                      type="button"
                      className="add-task-quiet"
                      onClick={() => setShowCreate(true)}
                    >
                      <Plus size={14} /> Add task
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </section>
      {showCreate && (
        <TaskCreateDialog
          projectId={projectId}
          onCreated={onCreated}
          onClose={() => setShowCreate(false)}
        />
      )}
    </main>
  );
}
