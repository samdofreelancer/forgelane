import { useState } from 'react';
import type { ApprovalItem } from '../../lib/api-client';

interface QuestionField {
  key: string;
  title: string;
  description?: string;
  type: string;
  required: boolean;
  hidden: boolean;
  options: Array<{ value: string; label: string }>;
  custom: boolean;
  defaultValue?: unknown;
}

function questionFields(payload: unknown): QuestionField[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const data = Reflect.get(payload, 'data');
  if (typeof data !== 'object' || data === null) return [];
  const form = Reflect.get(data, 'form');
  if (typeof form !== 'object' || form === null) return [];
  const fields = Reflect.get(form, 'fields');
  if (!Array.isArray(fields)) return [];
  return fields.flatMap((field): QuestionField[] => {
    if (typeof field !== 'object' || field === null) return [];
    const key = Reflect.get(field, 'key');
    const type = Reflect.get(field, 'type');
    if (typeof key !== 'string' || typeof type !== 'string') return [];
    const rawOptions = Reflect.get(field, 'options');
    const options = Array.isArray(rawOptions)
      ? rawOptions.flatMap((option): Array<{ value: string; label: string }> => {
          if (typeof option !== 'object' || option === null) return [];
          const value = Reflect.get(option, 'value');
          const label = Reflect.get(option, 'label');
          return typeof value === 'string'
            ? [{ value, label: typeof label === 'string' ? label : value }]
            : [];
        })
      : [];
    const title = Reflect.get(field, 'title');
    const description = Reflect.get(field, 'description');
    return [
      {
        key,
        type,
        title: typeof title === 'string' && title ? title : key,
        ...(typeof description === 'string' ? { description } : {}),
        required: Reflect.get(field, 'required') !== false,
        hidden: Reflect.get(field, 'hidden') === true,
        options,
        custom: Reflect.get(field, 'custom') === true,
        defaultValue: Reflect.get(field, 'default'),
      },
    ];
  });
}

function formDescription(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const data = Reflect.get(payload, 'data');
  if (typeof data !== 'object' || data === null) return undefined;
  const form = Reflect.get(data, 'form');
  if (typeof form !== 'object' || form === null) return undefined;
  const description = Reflect.get(form, 'description');
  return typeof description === 'string' && description.trim() ? description : undefined;
}

function permissionDetails(payload: unknown): { message?: string; resources: string[] } {
  if (typeof payload !== 'object' || payload === null) return { resources: [] };
  const data = Reflect.get(payload, 'data');
  if (typeof data !== 'object' || data === null) return { resources: [] };
  const message = Reflect.get(data, 'message');
  const rawResources = Reflect.get(data, 'resources');
  return {
    ...(typeof message === 'string' && message.trim() ? { message } : {}),
    resources: Array.isArray(rawResources)
      ? rawResources.filter((resource): resource is string => typeof resource === 'string')
      : [],
  };
}

export function ApprovalCard({
  approval,
  onResolve,
  pending,
}: {
  approval: ApprovalItem;
  onResolve: (resolution: unknown) => void;
  pending: boolean;
}) {
  const fields = questionFields(approval.payload);
  const description = formDescription(approval.payload);
  const permission = permissionDetails(approval.payload);
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.key,
        field.defaultValue ??
          (field.type === 'boolean' ? false : field.type === 'multiselect' ? [] : ''),
      ]),
    ),
  );
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [fallbackAnswer, setFallbackAnswer] = useState('{}');
  const [answerError, setAnswerError] = useState('');
  const missingRequired = fields.some((field) => {
    if (!field.required || field.hidden) return false;
    const value = values[field.key];
    if (value === '__custom') return !(customValues[field.key] ?? '').trim();
    if (field.type === 'multiselect') return !Array.isArray(value) || value.length === 0;
    if (field.type === 'boolean') return value !== true;
    return value === undefined || value === null || value === '';
  });
  return (
    <section className="approval-card panel">
      <div className="approval-card-heading">
        <span className="approval-kind">
          {approval.kind === 'permission' ? 'Permission required' : 'Decision required'}
        </span>
        <strong>{approval.title}</strong>
        {description && <p className="approval-description">{description}</p>}
      </div>
      {pending && (
        <p className="approval-saving" role="status">
          Saving approval…
        </p>
      )}
      {approval.kind === 'permission' ? (
        <>
          {permission.message && <p className="approval-description">{permission.message}</p>}
          {permission.resources.length > 0 && (
            <ul className="approval-resources" aria-label="Requested resources">
              {permission.resources.map((resource) => (
                <li key={resource}>
                  <code>{resource}</code>
                </li>
              ))}
            </ul>
          )}
          <div className="approval-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={pending}
              onClick={() => onResolve({ kind: 'permission', decision: 'once' })}
            >
              Allow once
            </button>
            <button
              className="button button-quiet"
              type="button"
              disabled={pending}
              onClick={() => onResolve({ kind: 'permission', decision: 'always' })}
            >
              Allow always
            </button>
            <button
              className="button button-danger"
              type="button"
              disabled={pending}
              onClick={() => onResolve({ kind: 'permission', decision: 'reject' })}
            >
              Deny
            </button>
          </div>
        </>
      ) : (
        <form
          className="approval-decision"
          onSubmit={(event) => {
            event.preventDefault();
            if (fields.length === 0) {
              try {
                const parsed: unknown = JSON.parse(fallbackAnswer);
                if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
                  throw new Error('Answer must be a JSON object');
                onResolve({ kind: 'decision', answer: parsed });
                setAnswerError('');
              } catch (error) {
                setAnswerError(error instanceof Error ? error.message : 'Invalid JSON');
              }
              return;
            }
            const answer = Object.fromEntries(
              fields.flatMap((field) => {
                let value = values[field.key];
                if (value === '__custom') value = customValues[field.key] ?? '';
                if (value === '' && !field.required) return [];
                if (field.type === 'integer' || field.type === 'number') value = Number(value);
                return [[field.key, value]];
              }),
            );
            onResolve({ kind: 'decision', answer });
          }}
        >
          {fields.length === 0 ? (
            <>
              <label htmlFor={`approval-answer-${approval.id}`}>Answer payload (JSON)</label>
              <textarea
                id={`approval-answer-${approval.id}`}
                rows={4}
                value={fallbackAnswer}
                onChange={(event) => setFallbackAnswer(event.target.value)}
              />
            </>
          ) : (
            fields
              .filter((field) => !field.hidden)
              .map((field) => {
                const id = `approval-${approval.id}-${field.key}`;
                const value = values[field.key];
                return (
                  <div className="approval-field" key={field.key}>
                    <label htmlFor={id}>
                      {field.title}
                      {field.required ? ' *' : ''}
                    </label>
                    {field.description && <p className="muted">{field.description}</p>}
                    {field.type === 'boolean' ? (
                      <input
                        id={id}
                        type="checkbox"
                        checked={value === true}
                        onChange={(event) =>
                          setValues((current) => ({
                            ...current,
                            [field.key]: event.target.checked,
                          }))
                        }
                      />
                    ) : field.type === 'multiselect' ? (
                      <select
                        id={id}
                        multiple
                        value={Array.isArray(value) ? (value as string[]) : []}
                        onChange={(event) =>
                          setValues((current) => ({
                            ...current,
                            [field.key]: Array.from(
                              event.target.selectedOptions,
                              (option) => option.value,
                            ),
                          }))
                        }
                      >
                        {field.options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    ) : field.options.length > 0 ? (
                      <>
                        <div
                          className="approval-option-list"
                          role="radiogroup"
                          aria-labelledby={id}
                        >
                          {field.options.map((option, index) => (
                            <label
                              className={`approval-option${value === option.value ? ' selected' : ''}`}
                              key={option.value}
                            >
                              <input
                                type="radio"
                                name={id}
                                value={option.value}
                                checked={value === option.value}
                                required={field.required && index === 0}
                                onChange={() =>
                                  setValues((current) => ({
                                    ...current,
                                    [field.key]: option.value,
                                  }))
                                }
                              />
                              <span className="approval-option-indicator" />
                              <span className="approval-option-copy">
                                <strong>{option.label}</strong>
                              </span>
                            </label>
                          ))}
                          {field.custom && (
                            <label
                              className={`approval-option${value === '__custom' ? ' selected' : ''}`}
                            >
                              <input
                                type="radio"
                                name={id}
                                value="__custom"
                                checked={value === '__custom'}
                                onChange={() =>
                                  setValues((current) => ({ ...current, [field.key]: '__custom' }))
                                }
                              />
                              <span className="approval-option-indicator" />
                              <span className="approval-option-copy">
                                <strong>Other…</strong>
                              </span>
                            </label>
                          )}
                        </div>
                        {field.custom && value === '__custom' && (
                          <input
                            aria-label={`${field.title} custom answer`}
                            required
                            value={customValues[field.key] ?? ''}
                            onChange={(event) =>
                              setCustomValues((current) => ({
                                ...current,
                                [field.key]: event.target.value,
                              }))
                            }
                          />
                        )}
                      </>
                    ) : (
                      <input
                        id={id}
                        type={
                          field.type === 'integer' || field.type === 'number' ? 'number' : 'text'
                        }
                        required={field.required}
                        value={String(value ?? '')}
                        onChange={(event) =>
                          setValues((current) => ({ ...current, [field.key]: event.target.value }))
                        }
                      />
                    )}
                  </div>
                );
              })
          )}
          {answerError && <p className="error-text">{answerError}</p>}
          <button
            className="button button-primary"
            type="submit"
            disabled={pending || (fields.length > 0 && missingRequired)}
          >
            {pending ? 'Submitting…' : 'Submit answer'}
          </button>
        </form>
      )}
    </section>
  );
}
