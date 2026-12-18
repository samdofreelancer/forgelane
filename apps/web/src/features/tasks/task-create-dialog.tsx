import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, apiClient, type Task } from '../../lib/api-client';

interface TaskCreateDialogProps {
  projectId: string;
  onCreated: (task: Task) => void;
  onClose: () => void;
}
export function TaskCreateDialog({ projectId, onCreated, onClose }: TaskCreateDialogProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);
  const [created, setCreated] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const savingRef = useRef(isSaving);
  onCloseRef.current = onClose;
  savingRef.current = isSaving;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>('#task-title')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!savingRef.current) onCloseRef.current();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (!savingRef.current) dialog?.querySelector<HTMLFormElement>('form')?.requestSubmit();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [
        ...dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || outcomeUnknown) return;
    setIsSaving(true);
    setError(null);
    try {
      const task = await apiClient.createTask(projectId, {
        title,
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setCreated(true);
      onCreated(task);
    } catch (cause) {
      if (cause instanceof ApiError) {
        setError(cause.message);
      } else {
        setOutcomeUnknown(true);
        setError(
          "We couldn't confirm whether the task was created. Do not submit again yet. Close this dialog and refresh the board to check Open before trying again.",
        );
      }
    } finally {
      setIsSaving(false);
    }
  }
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop is an intentional pointer target; keyboard dismissal is handled globally.
    <div
      className="modal-backdrop task-create-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="dialog panel task-create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">NEW WORK ITEM</p>
            <h2 id="task-dialog-title">Create task</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close"
            onClick={onClose}
            disabled={isSaving}
          >
            ×
          </button>
        </div>
        {created ? (
          <div className="success-text" role="status">
            Task created successfully.
          </div>
        ) : (
          <form className="form-stack" onSubmit={submit}>
            <label htmlFor="task-title">Task title</label>
            <input
              id="task-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What needs to be done?"
              required
              maxLength={200}
            />
            <label htmlFor="task-description">
              Description <span className="muted">(optional)</span>
            </label>
            <textarea
              id="task-description"
              className="task-create-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Add context and acceptance criteria…"
              maxLength={20000}
            />
            <div className="dialog-footer">
              <div className="task-create-footer-hints">
                <span className="status-hint">
                  New tasks start in <strong>Open</strong>
                </span>
                <span className="task-create-shortcut">Ctrl/Cmd + Enter to create</span>
              </div>
              <div className="task-create-footer-actions">
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                >
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={isSaving || outcomeUnknown || !title.trim()}
                >
                  {isSaving ? 'Creating…' : 'Create task'}
                </button>
              </div>
            </div>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </section>
    </div>,
    document.body,
  );
}
