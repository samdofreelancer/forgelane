import { useState } from 'react';
import { apiClient, type Task } from '../../lib/api-client';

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
  const [created, setCreated] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      setError(cause instanceof Error ? cause.message : 'Could not create task');
    } finally {
      setIsSaving(false);
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="dialog panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">NEW WORK ITEM</p>
            <h2 id="task-dialog-title">Create task</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close" onClick={onClose}>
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
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Add context and acceptance criteria…"
              maxLength={20000}
            />
            <div className="dialog-footer">
              <span className="status-hint">New tasks start in Open</span>
              <button className="button button-quiet" type="button" onClick={onClose}>
                Cancel
              </button>
              <button
                className="button button-primary"
                type="submit"
                disabled={isSaving || !title.trim()}
              >
                {isSaving ? 'Creating…' : 'Create task'}
              </button>
            </div>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
