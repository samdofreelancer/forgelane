import { type ConversationTurn, groupProviderEvents } from '@forgelane/conversation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleStop, Send } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { type ApprovalItem, apiClient, type ProviderModel } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';

interface StreamEvent {
  id: number;
  eventType: string;
  createdAt: string;
  payload: unknown;
}

function toProviderEvent(event: StreamEvent) {
  return {
    id: String(event.id),
    type: event.eventType,
    occurredAt: Math.floor(new Date(event.createdAt).getTime() / 1000),
    payload: event.payload,
  };
}

function TurnView({ turn }: { turn: ConversationTurn }) {
  return (
    <article className={`conversation-turn ${turn.role}`}>
      <header>
        <strong>
          {turn.role === 'assistant' ? 'Agent' : turn.role === 'user' ? 'You' : 'System'}
        </strong>
        <span>
          {turn.status === 'streaming' ? 'Working' : turn.status === 'error' ? 'Error' : ''}
        </span>
      </header>
      {turn.parts.map((part) => {
        if (part.type === 'tool')
          return (
            <details className="tool-part" key={part.id}>
              <summary>
                {part.toolName ?? 'Tool'} · {part.toolState ?? 'activity'}
              </summary>
              <pre>{part.content ?? JSON.stringify(part.output ?? part.input ?? {}, null, 2)}</pre>
            </details>
          );
        if (part.type === 'reasoning')
          return (
            <details className="reasoning-part" key={part.id}>
              <summary>Reasoning</summary>
              <p>{part.content}</p>
            </details>
          );
        return (
          <div className="conversation-part" key={part.id}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{part.content}</ReactMarkdown>
          </div>
        );
      })}
    </article>
  );
}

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
        required: Reflect.get(field, 'required') === true,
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
  return (
    <section className="approval-card panel">
      <div className="approval-card-heading">
        <span className="approval-kind">
          {approval.kind === 'permission' ? 'Permission required' : 'Decision required'}
        </span>
        <strong>{approval.title}</strong>
        {description && <p className="approval-description">{description}</p>}
      </div>
      {approval.kind === 'permission' ? (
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
            Always allow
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
                        <div className="approval-option-list" role="radiogroup" aria-labelledby={id}>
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
                                  setValues((current) => ({ ...current, [field.key]: option.value }))
                                }
                              />
                              <span className="approval-option-indicator" />
                              <span className="approval-option-copy">
                                <strong>{option.label}</strong>
                              </span>
                            </label>
                          ))}
                          {field.custom && (
                            <label className={`approval-option${value === '__custom' ? ' selected' : ''}`}>
                              <input
                                type="radio"
                                name={id}
                                value="__custom"
                                checked={value === '__custom'}
                                onChange={() => setValues((current) => ({ ...current, [field.key]: '__custom' }))}
                              />
                              <span className="approval-option-indicator" />
                              <span className="approval-option-copy"><strong>Other…</strong></span>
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
          <button className="button button-primary" type="submit" disabled={pending}>
            Submit answer
          </button>
        </form>
      )}
    </section>
  );
}

export function SessionPage({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState('');
  const [modelId, setModelId] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const context = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => apiClient.getSessionContext(sessionId),
  });
  const approvals = useQuery({
    queryKey: ['approvals', sessionId],
    queryFn: () => apiClient.listSessionApprovals(sessionId),
  });
  const models = useQuery({
    queryKey: ['models', context.data?.task.id],
    queryFn: () => {
      const taskId = context.data?.task.id;
      return taskId ? apiClient.listModels(taskId) : Promise.resolve([]);
    },
    enabled: Boolean(context.data),
  });
  const send = useMutation({
    mutationFn: (text: string) => {
      const selected = models.data?.find(
        (model: ProviderModel) => `${model.providerId}/${model.id}` === modelId,
      );
      return apiClient.sendMessage(
        sessionId,
        text,
        selected ? { providerId: selected.providerId, modelId: selected.id } : undefined,
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
  });
  const stop = useMutation({
    mutationFn: () => apiClient.stopSession(sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
  });
  const resolve = useMutation({
    mutationFn: ({ approvalId, resolution }: { approvalId: string; resolution: unknown }) =>
      apiClient.resolveApproval(approvalId, resolution),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['approvals', sessionId] }),
        queryClient.invalidateQueries({ queryKey: ['action-required'] }),
      ]);
    },
  });

  useEffect(() => {
    const source = new EventSource(`/api/sessions/${sessionId}/events?after=0`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = (messageEvent) => {
      try {
        const event = JSON.parse(messageEvent.data) as StreamEvent;
        setEvents((current) =>
          current.some((item) => item.id === event.id)
            ? current
            : [...current, event].sort((a, b) => a.id - b.id),
        );
        if (
          event.eventType === 'permission.asked' ||
          event.eventType === 'permission.updated' ||
          event.eventType === 'form.created' ||
          event.eventType === 'question.asked'
        ) {
          void queryClient.invalidateQueries({ queryKey: ['approvals', sessionId] });
          void queryClient.invalidateQueries({ queryKey: ['action-required'] });
        }
        if (
          event.eventType === 'session.idle' ||
          event.eventType === 'session.error' ||
          event.eventType === 'session.execution.succeeded' ||
          event.eventType === 'session.execution.failed' ||
          event.eventType === 'session.execution.interrupted'
        ) {
          void queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
        }
      } catch {
        /* Ignore malformed frames; EventSource will reconnect using Last-Event-ID. */
      }
    };
    return () => source.close();
  }, [queryClient, sessionId]);

  const turns = useMemo(() => groupProviderEvents(events.map(toProviderEvent)), [events]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = message.trim();
    if (!value || send.isPending) return;
    setMessage('');
    send.mutate(value);
  }

  if (context.isPending)
    return (
      <main className="page-shell">
        <div className="state-panel">Loading session…</div>
      </main>
    );
  if (context.isError)
    return (
      <main className="page-shell">
        <div className="state-panel error-panel">
          Could not load session. {context.error.message}
        </div>
      </main>
    );
  const isRunning =
    context.data.execution.status === 'running' || context.data.execution.status === 'starting';
  return (
    <main className="page-shell session-shell">
      <header className="topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <div className="topbar-actions">
          <span className="connection-state">
            <i className={connected ? 'online' : ''} />
            {connected ? 'Live' : 'Reconnecting'}
          </span>
          <NotificationBell />
        </div>
      </header>
      <section className="session-content">
        <a className="back-link" href={`/tasks/${context.data.task.id}`}>
          <ArrowLeft size={15} /> {context.data.task.title}
        </a>
        <div className="session-heading">
          <div>
            <p className="eyebrow">
              OPENCODE SESSION · {context.data.execution.status.toUpperCase()}
            </p>
            <h1>{context.data.session.title}</h1>
          </div>
          {isRunning && (
            <button
              className="button button-quiet"
              type="button"
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
            >
              <CircleStop size={15} /> Stop
            </button>
          )}
        </div>
        <div className="conversation-feed" aria-live="polite">
          {approvals.data?.map((approval) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              pending={resolve.isPending}
              onResolve={(resolution) => resolve.mutate({ approvalId: approval.id, resolution })}
            />
          ))}
          {resolve.isError && (
            <p className="error-text">Approval failed: {resolve.error.message}</p>
          )}
          {turns.every((turn) => turn.parts.every((part) => part.type === 'other')) && (
            <div className="state-panel">Waiting for the agent to respond…</div>
          )}
          {turns.filter((turn) => turn.parts.some((part) => part.type !== 'other')).map((turn) => (
            <TurnView key={turn.id} turn={turn} />
          ))}
        </div>
        <form className="composer panel" onSubmit={submit}>
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Message the agent…"
            rows={3}
            disabled={!isRunning}
          />
          <footer>
            <label className="model-field">
              <span>Model</span>
              <input
                value={modelSearch}
                onChange={(event) => setModelSearch(event.target.value)}
                placeholder="Search models…"
              />
              <select value={modelId} onChange={(event) => setModelId(event.target.value)}>
                <option value="">Current model</option>
                {models.data
                  ?.filter(
                    (model) =>
                      model.enabled &&
                      `${model.name} ${model.providerId} ${model.id}`
                        .toLowerCase()
                        .includes(modelSearch.toLowerCase()),
                  )
                  .map((model) => (
                    <option
                      key={`${model.providerId}/${model.id}`}
                      value={`${model.providerId}/${model.id}`}
                    >
                      {model.name} · {model.providerId}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="button button-primary"
              type="submit"
              disabled={!message.trim() || send.isPending || !isRunning}
            >
              <Send size={15} /> {send.isPending ? 'Sending…' : 'Send'}
            </button>
          </footer>
          {send.isError && <p className="error-text">Message failed: {send.error.message}</p>}
        </form>
      </section>
    </main>
  );
}
