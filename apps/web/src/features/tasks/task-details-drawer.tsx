import { Check, ExternalLink, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  apiClient,
  type ProjectLabel,
  type Task,
  type TaskChecklistItem,
} from '../../lib/api-client';

export function TaskDetailsDrawer({
  task,
  labels,
  onClose,
  onSaved,
  variant = 'drawer',
}: {
  task: Task;
  labels: ProjectLabel[];
  onClose: () => void;
  onSaved: (task: Task) => void;
  variant?: 'drawer' | 'modal';
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [checklist, setChecklist] = useState<TaskChecklistItem[]>(task.checklist);
  const [labelIds, setLabelIds] = useState(task.labels.map((label) => label.id));
  const [newItem, setNewItem] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const savingRef = useRef(saving);
  onCloseRef.current = onClose;
  savingRef.current = saving;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
    drawer?.querySelector<HTMLElement>('input, textarea, button, a')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!savingRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !drawer) return;
      const focusable = [
        ...drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus();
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
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  function addChecklistItem() {
    const text = newItem.trim();
    if (!text) return;
    setChecklist((items) => [...items, { id: crypto.randomUUID(), text, completed: false }]);
    setNewItem('');
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await apiClient.updateTask(task.id, {
        title: title.trim(),
        description: description.trim() || null,
        checklist,
        dueDate: dueDate || null,
        labelIds,
      });
      onSaved(updated);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save task details');
    } finally {
      setSaving(false);
    }
  }

  const content = (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes the modal; dialog content is a separate accessible region.
    <div
      className={
        variant === 'modal' ? 'modal-backdrop task-details-modal-backdrop' : 'task-drawer-backdrop'
      }
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <aside
        ref={drawerRef}
        className={variant === 'modal' ? 'dialog panel task-details-modal' : 'task-details-drawer'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-drawer-title"
        tabIndex={-1}
      >
        <header className="task-drawer-header">
          <div>
            <p className="eyebrow">TASK DETAILS · #{task.id.slice(0, 8)}</p>
            <h2 id="task-drawer-title">Edit card</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close task details"
            onClick={onClose}
            disabled={saving}
          >
            <X size={17} />
          </button>
        </header>
        <form className="task-drawer-form" onSubmit={save}>
          <label htmlFor="drawer-task-title">Title</label>
          <input
            id="drawer-task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
          />
          <label htmlFor="drawer-task-description">Description</label>
          <textarea
            id="drawer-task-description"
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={20000}
          />
          <label htmlFor="drawer-task-due-date">Due date</label>
          <div className="task-drawer-due-date-control">
            <input
              id="drawer-task-due-date"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
            {dueDate ? (
              <button
                type="button"
                className="button button-quiet task-drawer-clear-due-date"
                onClick={() => setDueDate('')}
                disabled={saving}
              >
                Clear date
              </button>
            ) : (
              <span className="task-drawer-due-date-empty">No due date set</span>
            )}
          </div>
          {dueDate && (
            <p className="task-drawer-due-date-preview">
              Due{' '}
              {new Date(`${dueDate}T00:00:00`).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })}
            </p>
          )}
          <fieldset className="task-drawer-fieldset">
            <legend>Labels</legend>
            {labels.length === 0 && (
              <p className="muted">No project labels. Create labels from the board toolbar.</p>
            )}
            <div className="task-drawer-labels">
              {labels.map((label) => (
                <label key={label.id}>
                  <input
                    type="checkbox"
                    checked={labelIds.includes(label.id)}
                    onChange={(event) =>
                      setLabelIds((current) =>
                        event.target.checked
                          ? [...current, label.id]
                          : current.filter((id) => id !== label.id),
                      )
                    }
                  />
                  <span className="task-label-dot" style={{ background: label.color }} />
                  {label.name}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="task-drawer-fieldset">
            <legend>
              Checklist{' '}
              <span>
                {checklist.filter((item) => item.completed).length}/{checklist.length}
              </span>
            </legend>
            <div className="task-drawer-checklist">
              {checklist.map((item) => (
                <div className="task-drawer-check-item" key={item.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={item.completed}
                      onChange={(event) =>
                        setChecklist((items) =>
                          items.map((entry) =>
                            entry.id === item.id
                              ? { ...entry, completed: event.target.checked }
                              : entry,
                          ),
                        )
                      }
                    />
                    <span className={item.completed ? 'completed' : ''}>{item.text}</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove ${item.text}`}
                    onClick={() =>
                      setChecklist((items) => items.filter((entry) => entry.id !== item.id))
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="task-drawer-add-check">
              <input
                aria-label="New checklist item"
                value={newItem}
                onChange={(event) => setNewItem(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addChecklistItem();
                  }
                }}
                placeholder="Add checklist item"
              />
              <button
                type="button"
                className="button button-quiet"
                onClick={addChecklistItem}
                disabled={!newItem.trim()}
              >
                <Plus size={13} /> Add
              </button>
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          <footer className="task-drawer-footer">
            <a href={`/tasks/${task.id}`} className="task-drawer-open-link">
              Open task workspace <ExternalLink size={13} />
            </a>
            <button
              type="button"
              className="button button-quiet"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={saving || !title.trim()}
            >
              {saving ? (
                'Saving…'
              ) : (
                <>
                  <Check size={14} /> Save
                </>
              )}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  );

  return variant === 'modal' ? createPortal(content, document.body) : content;
}
