import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Circle, Clock3, Plus, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiClient, type Task } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
import { TaskCreateDialog } from '../tasks/task-create-dialog';
import { TaskDetailsDrawer } from '../tasks/task-details-drawer';
import { BoardTaskCard } from './board-task-card';
import {
  type BoardFilters,
  type BoardSort,
  filterBoardTasks,
  getLocalDateString,
  sortBoardTasks,
} from './board-task-utils';
import { BoardToolbar } from './board-toolbar';
import { ProjectLabelManager } from './project-label-manager';

const columns = [
  { status: 'open', title: 'Open', icon: Circle },
  { status: 'in_progress', title: 'In Progress', icon: Sparkles },
  { status: 'review', title: 'Review', icon: ShieldCheck },
  { status: 'monitoring', title: 'Monitoring', icon: Radio },
  { status: 'done', title: 'Done', icon: Clock3 },
] as const;
const initialFilters: BoardFilters = {
  search: '',
  labelIds: [],
  labelMatch: 'any',
  dueDate: 'all',
};

export function BoardPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [showLabelManager, setShowLabelManager] = useState(false);
  const [newTask, setNewTask] = useState<Task | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [filters, setFilters] = useState<BoardFilters>(initialFilters);
  const [sortByStatus, setSortByStatus] = useState<Record<string, BoardSort>>({});
  const today = getLocalDateString();
  const tasks = useQuery({
    queryKey: ['tasks', projectId],
    queryFn: () => apiClient.listTasks(projectId),
  });
  const labels = useQuery({
    queryKey: ['project-labels', projectId],
    queryFn: () => apiClient.listProjectLabels(projectId),
  });
  const project = useQuery({
    queryKey: ['projects'],
    queryFn: apiClient.listProjects,
    select: (items) => items.find((item) => item.id === projectId),
  });
  const visibleTasks = useMemo(
    () => (tasks.data ? filterBoardTasks(tasks.data, filters, today) : []),
    [tasks.data, filters, today],
  );
  const selectedTask = tasks.data?.find((task) => task.id === selectedTaskId) ?? null;

  async function onCreated(task: Task) {
    setNewTask(task);
    await queryClient.invalidateQueries({ queryKey: ['tasks', projectId] });
    setShowCreate(false);
  }

  async function onSaved(task: Task) {
    queryClient.setQueryData<Task[]>(['tasks', projectId], (current) =>
      current?.map((item) => (item.id === task.id ? task : item)),
    );
    setSelectedTaskId(null);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['task', task.id] }),
    ]);
  }

  async function refreshLabels() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['project-labels', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['tasks', projectId] }),
    ]);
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
          <>
            <BoardToolbar
              labels={labels.data ?? []}
              filters={filters}
              resultCount={visibleTasks.length}
              onChange={setFilters}
              onManageLabels={() => setShowLabelManager(true)}
            />
            <p className="board-scroll-hint">Scroll horizontally to see all five lanes.</p>
            {labels.isError && (
              <p className="error-text" role="alert">
                Could not load project labels. {labels.error.message}
              </p>
            )}
            <section className="kanban-board" aria-label="Project task board">
              {columns.map((column) => {
                const laneTasks = visibleTasks.filter((task) => task.status === column.status);
                const items = sortBoardTasks(laneTasks, sortByStatus[column.status] ?? 'default');
                const unfilteredLaneCount = tasks.data.filter(
                  (task) => task.status === column.status,
                ).length;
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
                      <label className="column-sort-label">
                        <span className="sr-only">Sort {column.title} tasks</span>
                        <select
                          aria-label={`Sort ${column.title} tasks`}
                          value={sortByStatus[column.status] ?? 'default'}
                          onChange={(event) =>
                            setSortByStatus((current) => ({
                              ...current,
                              [column.status]: event.target.value as BoardSort,
                            }))
                          }
                        >
                          <option value="default">Default</option>
                          <option value="title">Title</option>
                          <option value="due-date">Due date</option>
                          <option value="updated">Last updated</option>
                        </select>
                      </label>
                    </header>
                    <div className="task-list">
                      {items.map((task) => (
                        <BoardTaskCard
                          key={task.id}
                          task={task}
                          today={today}
                          onOpen={setSelectedTaskId}
                        />
                      ))}
                      {items.length === 0 && (
                        <p className="column-empty">
                          {unfilteredLaneCount > 0 ? 'No matching tasks' : 'No tasks yet'}
                        </p>
                      )}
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
            </section>
          </>
        )}
      </section>
      {showCreate && (
        <TaskCreateDialog
          projectId={projectId}
          onCreated={onCreated}
          onClose={() => setShowCreate(false)}
        />
      )}
      {selectedTask && (
        <TaskDetailsDrawer
          task={selectedTask}
          labels={labels.data ?? []}
          onClose={() => setSelectedTaskId(null)}
          onSaved={onSaved}
          variant="modal"
        />
      )}
      {showLabelManager && (
        <ProjectLabelManager
          projectId={projectId}
          labels={labels.data ?? []}
          onChanged={refreshLabels}
          onClose={() => setShowLabelManager(false)}
        />
      )}
    </main>
  );
}
