import { useEffect, useRef, useState } from 'react';
import { apiClient, type ProjectLabel } from '../../lib/api-client';

const palette = ['#d94b4b', '#e58a35', '#c5a332', '#389b69', '#3486c8', '#8666bd', '#8a9299'];

export function ProjectLabelManager({
  projectId,
  labels,
  onChanged,
  onClose,
}: {
  projectId: string;
  labels: ProjectLabel[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(palette[0] ?? '#389b69');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>('input, button')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [
        ...dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ];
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

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.createProjectLabel(projectId, { name: name.trim(), color });
      setName('');
      await onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create label');
    } finally {
      setSaving(false);
    }
  }

  async function update(label: ProjectLabel, nextName: string, nextColor: string) {
    setError(null);
    try {
      await apiClient.updateProjectLabel(projectId, label.id, {
        name: nextName.trim(),
        color: nextColor,
      });
      setEditing(null);
      await onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update label');
    }
  }

  async function remove(label: ProjectLabel) {
    if (!window.confirm(`Delete label “${label.name}”? Tasks and their other labels will be kept.`))
      return;
    setError(null);
    try {
      await apiClient.deleteProjectLabel(projectId, label.id);
      await onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete label');
    }
  }

  return (
    <div className="task-drawer-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="label-manager-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="label-manager-title"
        tabIndex={-1}
      >
        <header className="task-drawer-header">
          <div>
            <p className="eyebrow">PROJECT SETTINGS</p>
            <h2 id="label-manager-title">Manage labels</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close label manager"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <form className="label-manager-create" onSubmit={create}>
          <label htmlFor="new-project-label">New label</label>
          <div>
            <input
              id="new-project-label"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Bug, Feature"
              maxLength={40}
              required
            />
            <select
              aria-label="New label color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
            >
              {palette.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <button
              className="button button-primary"
              type="submit"
              disabled={saving || !name.trim()}
            >
              {saving ? 'Adding…' : 'Add label'}
            </button>
          </div>
        </form>
        <div className="label-manager-list">
          {labels.length === 0 ? (
            <p className="muted">No labels created yet.</p>
          ) : (
            labels.map((label) => (
              <LabelRow
                key={label.id}
                label={label}
                editing={editing === label.id}
                onEdit={() => setEditing(label.id)}
                onCancel={() => setEditing(null)}
                onSave={update}
                onDelete={remove}
              />
            ))
          )}
        </div>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <footer className="task-drawer-footer">
          <button className="button button-quiet" type="button" onClick={onClose}>
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}

function LabelRow({
  label,
  editing,
  onEdit,
  onCancel,
  onSave,
  onDelete,
}: {
  label: ProjectLabel;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (label: ProjectLabel, name: string, color: string) => void;
  onDelete: (label: ProjectLabel) => void;
}) {
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  return (
    <div className="label-manager-row">
      {editing ? (
        <>
          <input
            aria-label={`Rename ${label.name}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={40}
          />
          <input
            aria-label={`Color for ${label.name}`}
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
          <button type="button" onClick={() => onSave(label, name, color)} disabled={!name.trim()}>
            Save
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <span
            className="task-label-chip"
            style={{ '--label-color': label.color } as React.CSSProperties}
          >
            {label.name}
          </span>
          <button type="button" onClick={onEdit}>
            Edit
          </button>
          <button type="button" onClick={() => onDelete(label)}>
            Delete
          </button>
        </>
      )}
    </div>
  );
}
