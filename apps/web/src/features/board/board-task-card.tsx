import { CheckSquare, CircleDot, Clock3, ExternalLink } from 'lucide-react';
import type { Task } from '../../lib/api-client';
import { getDueDateState } from './board-task-utils';

export function BoardTaskCard({
  task,
  today,
  onOpen,
}: {
  task: Task;
  today: string;
  onOpen: (taskId: string) => void;
}) {
  const completed = task.checklist.filter((item) => item.completed).length;
  const dueState = getDueDateState(task.dueDate, today);
  return (
    <button
      type="button"
      className="task-card panel"
      onClick={() => onOpen(task.id)}
      aria-label={`Open task ${task.title}`}
    >
      <span className="task-card-topline">
        <small className="task-card-id">#{task.id.slice(0, 8)}</small>
        {task.status === 'in_progress' && task.currentExecutionId && (
          <span className="task-card-running">
            <CircleDot size={11} /> Agent active
          </span>
        )}
      </span>
      <strong className="task-card-title">{task.title}</strong>
      {task.description && <span className="task-card-preview">{task.description}</span>}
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
      <span className="task-card-footer">
        {task.checklist.length > 0 && (
          <span className="task-card-checklist">
            <CheckSquare size={12} /> {completed}/{task.checklist.length}
          </span>
        )}
        {task.dueDate && (
          <span className={`task-card-due ${dueState}`}>
            <Clock3 size={12} />{' '}
            {dueState === 'overdue' ? 'Overdue' : dueState === 'soon' ? 'Due soon' : task.dueDate}
          </span>
        )}
        <ExternalLink size={12} className="task-card-open-icon" aria-hidden="true" />
      </span>
    </button>
  );
}
