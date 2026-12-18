import { Filter, Search, X } from 'lucide-react';
import { useRef } from 'react';
import type { ProjectLabel } from '../../lib/api-client';
import type { BoardFilters } from './board-task-utils';

export function BoardToolbar({
  labels,
  filters,
  resultCount,
  onChange,
  onManageLabels,
}: {
  labels: ProjectLabel[];
  filters: BoardFilters;
  resultCount: number;
  onChange: (filters: BoardFilters) => void;
  onManageLabels: () => void;
}) {
  const labelMenuRef = useRef<HTMLDetailsElement>(null);
  const active = filters.search.trim() || filters.labelIds.length > 0 || filters.dueDate !== 'all';
  return (
    <section className="board-toolbar" aria-label="Board filters">
      <label className="board-search">
        <Search size={15} />
        <span className="sr-only">Search tasks</span>
        <input
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
          placeholder="Search tasks…"
        />
      </label>
      <details
        className="board-filter-menu"
        ref={labelMenuRef}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && labelMenuRef.current?.open) {
            event.preventDefault();
            labelMenuRef.current.open = false;
            labelMenuRef.current.querySelector('summary')?.focus();
          }
        }}
      >
        <summary>
          <Filter size={14} /> Labels
          {filters.labelIds.length > 0 ? ` (${filters.labelIds.length})` : ''}
        </summary>
        <div className="board-filter-popover">
          <div className="board-filter-popover-heading">
            <strong>Filter by labels</strong>
            <button
              type="button"
              onClick={() => {
                if (labelMenuRef.current) labelMenuRef.current.open = false;
                onManageLabels();
              }}
            >
              Manage labels
            </button>
          </div>
          <label className="board-filter-match">
            Match
            <select
              value={filters.labelMatch}
              onChange={(event) =>
                onChange({
                  ...filters,
                  labelMatch: event.target.value as BoardFilters['labelMatch'],
                })
              }
            >
              <option value="any">Any selected label</option>
              <option value="all">All selected labels</option>
            </select>
          </label>
          {labels.length === 0 ? (
            <p className="board-filter-empty">No project labels yet.</p>
          ) : (
            labels.map((label) => (
              <label className="board-filter-label" key={label.id}>
                <input
                  type="checkbox"
                  checked={filters.labelIds.includes(label.id)}
                  onChange={(event) =>
                    onChange({
                      ...filters,
                      labelIds: event.target.checked
                        ? [...filters.labelIds, label.id]
                        : filters.labelIds.filter((id) => id !== label.id),
                    })
                  }
                />
                <span className="task-label-dot" style={{ background: label.color }} />
                {label.name}
              </label>
            ))
          )}
        </div>
      </details>
      <label className="board-select-filter">
        Due date
        <select
          aria-label="Filter by due date"
          value={filters.dueDate}
          onChange={(event) =>
            onChange({ ...filters, dueDate: event.target.value as BoardFilters['dueDate'] })
          }
        >
          <option value="all">Any date</option>
          <option value="overdue">Overdue</option>
          <option value="soon">Due soon</option>
          <option value="none">No due date</option>
        </select>
      </label>
      <span className="board-result-count" aria-live="polite" aria-atomic="true">
        {resultCount} {resultCount === 1 ? 'card' : 'cards'}
      </span>
      {active && (
        <button
          className="board-clear-filters"
          type="button"
          onClick={() => onChange({ search: '', labelIds: [], labelMatch: 'any', dueDate: 'all' })}
        >
          <X size={13} /> Clear filters
        </button>
      )}
      {active && (
        <section className="board-active-filters" aria-label="Active filters">
          {filters.search.trim() && (
            <button type="button" onClick={() => onChange({ ...filters, search: '' })}>
              Search: {filters.search.trim()} <X size={11} />
            </button>
          )}
          {filters.labelIds.map((id) => (
            <button
              type="button"
              key={id}
              onClick={() =>
                onChange({ ...filters, labelIds: filters.labelIds.filter((item) => item !== id) })
              }
            >
              {labels.find((label) => label.id === id)?.name ?? 'Label'} <X size={11} />
            </button>
          ))}
          {filters.dueDate !== 'all' && (
            <button type="button" onClick={() => onChange({ ...filters, dueDate: 'all' })}>
              Due: {filters.dueDate} <X size={11} />
            </button>
          )}
        </section>
      )}
    </section>
  );
}
