import { ArrowUpRight, CheckSquare, CircleDot, Clock3, Play } from 'lucide-react';
import { useState } from 'react';
import type { Task } from '../../lib/api-client';
import { getDueDateState } from './board-task-utils';

export function BoardTaskCard({
  task,
  today,
  onOpen,
  onUpdateDueDate,
  onStartSession,
  startingSession,
  draggable,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  today: string;
  onOpen: (taskId: string) => void;
  onUpdateDueDate: (taskId: string, dueDate: string | null) => Promise<void>;
  onStartSession: (taskId: string) => Promise<void>;
  startingSession: boolean;
  draggable: boolean;
  onDragStart: (event: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}) {
  const [savingDueDate, setSavingDueDate] = useState(false);
  const [dueDateError, setDueDateError] = useState<string | null>(null);
  const [startSessionError, setStartSessionError] = useState<string | null>(null);
  const completed = task.checklist.filter((item) => item.completed).length;
  const dueState = getDueDateState(task.dueDate, today);
  const description = task.description?.trim();
  const showDescription = Boolean(
    description && description.toLocaleLowerCase() !== task.title.trim().toLocaleLowerCase(),
  );
  const formattedDueDate = task.dueDate
    ? new Date(`${task.dueDate}T00:00:00`).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
      })
    : null;
  return (
    <article
      className="task-card-shell panel"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="task-card"
        onClick={() => onOpen(task.id)}
        aria-label={`Open task ${task.title}`}
      >
        {task.status === 'in_progress' && task.currentExecutionId && (
          <span className="task-card-topline">
            <span className="task-card-running">
              <CircleDot size={11} /> Agent active
            </span>
          </span>
        )}
        <strong className="task-card-title">{task.title}</strong>
        {showDescription && <span className="task-card-preview">{description}</span>}
        {(task.labels.length > 0 || task.checklist.length > 0) && (
          <span className="task-card-meta-strip">
            {task.labels.length > 0 && (
              <span className="task-card-labels">
                {task.labels.map((label) => (
                  <span
                    className="task-label-chip"
                    key={label.id}
                    style={{ '--label-color': label.color } as React.CSSProperties}
                  >
                    {label.name}
                  </span>
                ))}
              </span>
            )}
            {task.checklist.length > 0 && (
              <span className="task-card-checklist">
                <CheckSquare size={12} /> {completed}/{task.checklist.length} checklist
              </span>
            )}
          </span>
        )}
      </button>
      <footer className="task-card-footer">
        <label className={`task-card-due-editor ${task.dueDate ? dueState : 'due-unset'}`}>
          <Clock3 className="task-card-due-icon" size={12} aria-hidden="true" />
          <span
            className="task-card-due-label"
            title={
              task.dueDate
                ? `${dueState === 'overdue' ? 'Overdue' : dueState === 'soon' ? 'Due soon' : 'Due'} · ${formattedDueDate}`
                : undefined
            }
          >
            {formattedDueDate ?? '+ Due date'}
          </span>
          <input
            type="date"
            aria-label={`Due date for ${task.title}`}
            value={task.dueDate ?? ''}
            disabled={savingDueDate}
            title={task.dueDate ? 'Change due date' : 'Set due date'}
            onClick={(event) => {
              // The date input is intentionally transparent and covers the whole
              // due-date footer control. Explicitly open the native picker so
              // clicking the compact label reliably opens it in Chromium.
              event.stopPropagation();
              if (typeof event.currentTarget.showPicker === 'function') {
                event.currentTarget.showPicker();
              }
            }}
            onChange={async (event) => {
              const value = event.target.value;
              setSavingDueDate(true);
              setDueDateError(null);
              try {
                await onUpdateDueDate(task.id, value || null);
              } catch (cause) {
                setDueDateError(
                  cause instanceof Error ? cause.message : 'Could not update due date',
                );
              } finally {
                setSavingDueDate(false);
              }
            }}
          />
        </label>
        {task.status === 'open' ? (
          <button
            type="button"
            className="task-card-workspace-link task-card-footer-action"
            disabled={startingSession}
            onClick={async () => {
              setStartSessionError(null);
              try {
                await onStartSession(task.id);
              } catch (cause) {
                setStartSessionError(
                  cause instanceof Error ? cause.message : 'Could not start session',
                );
              }
            }}
            aria-label={`Start session for ${task.title}`}
          >
            <Play size={12} aria-hidden="true" />
            <span>{startingSession ? 'Starting…' : 'Start session'}</span>
          </button>
        ) : (
          <a
            className="task-card-workspace-link task-card-footer-action"
            href={`/tasks/${task.id}`}
            aria-label="Open workspace AI"
          >
            <span>Workspace AI</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        )}
      </footer>
      {dueDateError && (
        <span className="task-card-due-error" role="alert">
          {dueDateError}
        </span>
      )}
      {startSessionError && (
        <span className="task-card-due-error" role="alert">
          {startSessionError}
        </span>
      )}
    </article>
  );
}
