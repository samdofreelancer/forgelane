import { type ConversationTurn, groupProviderEvents } from '@forgelane/conversation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowUp, Check, CircleStop, Copy } from 'lucide-react';
import {
  Children,
  cloneElement,
  isValidElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { type ApprovalItem, apiClient } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';

function remarkAgentResponseFixes() {
  return (tree: { children?: unknown[] }) => {
    const visit = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const current = node as { type?: string; value?: unknown; children?: unknown[] };
      if (typeof current.value === 'string') {
        let value = current.value;
        if (current.type === 'text') {
          value = value.replace(/\$\\rightarrow\$/g, '→').replace(/\$\\leftrightarrow\$/g, '↔');
        }
        // Correct this known typo consistently, including inline and fenced code samples.
        current.value = value.replace(/\bstio\b/g, 'stdio');
        return;
      }
      current.children?.forEach(visit);
    };
    tree.children?.forEach(visit);
  };
}

function toolParameterSummary(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const candidates = ['command', 'filePath', 'path', 'pattern', 'query', 'searchQuery', 'url'];
  for (const key of candidates) {
    const value = Reflect.get(input, key);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function isSubagentTool(toolName: string | undefined): boolean {
  const normalized = toolName?.trim().toLowerCase() ?? '';
  return normalized === 'task' || normalized.includes('subagent') || normalized.includes('delegate');
}

function runningSubagentCount(turns: ConversationTurn[]): number {
  return turns.reduce(
    (count, turn) =>
      count +
      turn.parts.filter(
        (part) =>
          part.type === 'tool' &&
          isSubagentTool(part.toolName) &&
          ['running', 'in_progress', 'working'].includes((part.toolState ?? '').toLowerCase()),
      ).length,
    0,
  );
}

function markdownNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(markdownNodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return markdownNodeText(node.props.children);
  return '';
}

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

export function scrollConversationToBottom(feed: HTMLDivElement, _embedded: boolean): void {
  // The feed itself owns overflow in both standalone Session and the split Task Detail
  // workspace. Scrolling the legacy .task-session-scroll wrapper does nothing because
  // that wrapper is now a clipped flex layout rather than the scroll viewport.
  feed.scrollTo({ top: feed.scrollHeight, behavior: 'auto' });
}

export function TurnView({
  turn,
  onApplyDescription,
  onApplyChecklist,
}: {
  turn: ConversationTurn;
  onApplyDescription?: (response: string) => void;
  onApplyChecklist?: (items: string[]) => void;
}) {
  const textParts = turn.parts.filter(
    (part) => part.type === 'text' && typeof part.content === 'string' && part.content.length > 0,
  );
  // Keep the provider's original whitespace/indentation: trimming each part can destroy
  // indentation that Markdown uses to express nested lists and continuation blocks.
  const response = textParts.map((part) => part.content ?? '').join('\n\n');
  const proposedChecklist = [...response.matchAll(/^\s*[-*+]\s+\[[ xX]\]\s+(.+)$/gm)]
    .map((match) => match[1]?.trim() ?? '')
    .filter(Boolean);
  const headings = [...response.matchAll(/^##\s+(.+)$/gm)]
    .map((match) => match[1]?.trim() ?? '')
    .filter(Boolean);
  const headingCounts = new Map<string, number>();
  const turnSlug = turn.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const headingId = (title: string) => {
    const slug = title
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '');
    const occurrence = headingCounts.get(slug) ?? 0;
    headingCounts.set(slug, occurrence + 1);
    return `response-${turnSlug}-${slug}-${occurrence + 1}`;
  };
  let taskCheckboxIndex = 0;
  const toolParts = turn.parts.filter((part) => part.type === 'tool');
  const latestTool = toolParts.at(-1);
  const latestToolInput = latestTool?.input;
  const latestToolTarget =
    latestToolInput && typeof latestToolInput === 'object'
      ? ['command', 'filePath', 'path', 'pattern', 'url']
          .map((key) => Reflect.get(latestToolInput, key))
          .find((value): value is string => typeof value === 'string' && value.length > 0)
      : undefined;
  const latestToolState = latestTool?.toolState ?? 'Activity';
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  if (!response && toolParts.length === 0) return null;
  const duration =
    turn.role === 'assistant' && turn.status === 'completed' && turn.startedAt && turn.completedAt
      ? Math.max(0, turn.completedAt - turn.startedAt)
      : undefined;
  const durationLabel =
    duration === undefined
      ? undefined
      : duration < 60
        ? `${duration}s`
        : duration < 3600
          ? `${Math.floor(duration / 60)}m ${duration % 60}s`
          : `${Math.floor(duration / 3600)}h ${Math.floor((duration % 3600) / 60)}m`;
  const outputTokens = turn.rawEvents.reduce(
    (latest, event) => {
      const payload = event.payload;
      if (!payload || typeof payload !== 'object') return latest;
      const data = Reflect.get(payload, 'data');
      const info = data && typeof data === 'object' ? Reflect.get(data, 'info') : undefined;
      const tokens = info && typeof info === 'object' ? Reflect.get(info, 'tokens') : undefined;
      const output =
        tokens && typeof tokens === 'object' ? Reflect.get(tokens, 'output') : undefined;
      return typeof output === 'number' && Number.isFinite(output) ? output : latest;
    },
    undefined as number | undefined,
  );
  const tokensPerSecond =
    outputTokens !== undefined && duration !== undefined && duration > 0
      ? Math.round(outputTokens / duration)
      : undefined;
  return (
    <article className={`conversation-turn ${turn.role}`} data-turn-id={turn.id}>
      <header className="conversation-turn-header">
        <strong>
          {turn.role === 'assistant' ? 'Agent response' : turn.role === 'user' ? 'You' : 'System'}
        </strong>
        {turn.status === 'streaming' && <span>Working</span>}
        {turn.status === 'error' && <span>Error</span>}
      </header>
      {toolParts.length > 0 && (
        <section className="tool-activity-list" aria-label="Tool activity">
          <details className="tool-activity-group">
            <summary>
              <strong>Tool calls</strong>
              <span>
                {toolParts.length} {toolParts.length === 1 ? 'call' : 'calls'}
              </span>
              {latestTool && (
                <small className="tool-activity-latest">
                  Latest · {latestTool.toolName ?? 'Tool'} · {latestToolState}
                  {latestToolTarget ? ` · ${latestToolTarget}` : ''}
                </small>
              )}
            </summary>
            {toolParts.map((part) => {
              const state = part.toolState ?? 'Activity';
              const stateClass = state.toLowerCase().replace(/[^a-z]+/g, '-');
              const parameterSummary = toolParameterSummary(part.input);
              const input =
                part.input === undefined ? undefined : JSON.stringify(part.input, null, 2);
              const output =
                part.output === undefined ? part.content : JSON.stringify(part.output, null, 2);
              return (
                <details className="tool-activity" key={part.id}>
                  <summary>
                    <span className={`tool-activity-status ${stateClass}`} aria-hidden="true" />
                    <strong>{part.toolName ?? 'Tool'}</strong>
                    <span className="tool-activity-state">{state}</span>
                    {parameterSummary && (
                      <span className="tool-activity-parameter" title={parameterSummary}>
                        {parameterSummary}
                      </span>
                    )}
                  </summary>
                  {(input || output) && (
                    <div className="tool-activity-details">
                      {input && (
                        <pre>
                          <strong>Input</strong>
                          {'\n'}
                          {input}
                        </pre>
                      )}
                      {output && (
                        <pre>
                          <strong>Output</strong>
                          {'\n'}
                          {output}
                        </pre>
                      )}
                    </div>
                  )}
                </details>
              );
            })}
          </details>
        </section>
      )}
      {response && (
        <section className="conversation-response">
          <div className="conversation-part">
            {headings.length >= 3 && (
              <nav className="response-toc" aria-label="Response contents">
                <details>
                  <summary>On this response · {headings.length} sections</summary>
                  <ol>
                    {headings.map((heading, index) => {
                      const slug = heading
                        .normalize('NFKD')
                        .toLowerCase()
                        .replace(/[^\p{L}\p{N}]+/gu, '-')
                        .replace(/^-|-$/g, '');
                      const occurrence = headings.slice(0, index).filter(
                        (item) =>
                          item
                            .normalize('NFKD')
                            .toLowerCase()
                            .replace(/[^\p{L}\p{N}]+/gu, '-')
                            .replace(/^-|-$/g, '') === slug,
                      ).length;
                      return (
                        <li key={`${slug}-${occurrence + 1}`}>
                          <a href={`#response-${turnSlug}-${slug}-${occurrence + 1}`}>{heading}</a>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              </nav>
            )}
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkAgentResponseFixes]}
              components={{
                li: ({ children, node: _node, ...props }) => {
                  if (props.className !== 'task-list-item') return <li {...props}>{children}</li>;
                  const checkboxId = `task-checkbox-${turnSlug}-${taskCheckboxIndex++}`;
                  const childNodes = Children.toArray(children);
                  const inlineChildren: ReactNode[] = [];
                  const nestedLists: ReactNode[] = [];
                  for (const child of childNodes) {
                    if (isValidElement(child) && (child.type === 'ul' || child.type === 'ol')) {
                      nestedLists.push(child);
                    } else if (
                      isValidElement<{ type?: string; id?: string }>(child) &&
                      child.type === 'input' &&
                      child.props.type === 'checkbox'
                    ) {
                      inlineChildren.push(cloneElement(child, { id: checkboxId }));
                    } else {
                      inlineChildren.push(child);
                    }
                  }
                  return (
                    <li {...props} className={props.className ?? 'task-list-item'}>
                      <label className="task-list-label" htmlFor={checkboxId}>
                        {inlineChildren}
                      </label>
                      {nestedLists}
                    </li>
                  );
                },
                input: ({ checked, node: _node, ...props }) => (
                  <input
                    {...props}
                    type="checkbox"
                    defaultChecked={Boolean(checked)}
                    disabled={false}
                  />
                ),
                table: ({ children, node: _node, ...props }) => (
                  <div className="markdown-table-scroll">
                    <table {...props}>{children}</table>
                  </div>
                ),
                pre: ({ children, node: _node, ...props }) => {
                  const code = markdownNodeText(children);
                  return (
                    <div className="markdown-code-block">
                      <button
                        className="markdown-code-copy"
                        type="button"
                        title="Copy code"
                        aria-label="Copy code"
                        onClick={() => {
                          void navigator.clipboard.writeText(code).then(() => setCopiedCode(true));
                        }}
                      >
                        {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                      <pre {...props}>{children}</pre>
                    </div>
                  );
                },
                h2: ({ children, node: _node, ...props }) => (
                  <h2 id={headingId(String(children))} {...props}>
                    {children}
                  </h2>
                ),
              }}
            >
              {response}
            </ReactMarkdown>
          </div>
        </section>
      )}
      {turn.role === 'assistant' && turn.status === 'completed' && response && (
        <footer className="conversation-turn-footer">
          {response && (
            <button
              className="copy-response-button"
              type="button"
              title="Copy response"
              aria-label="Copy response"
              onClick={() => {
                void navigator.clipboard.writeText(response).then(() => setCopied(true));
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span className="copy-response-label">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
          <div className="response-metadata">
            {turn.model && <span className="response-model">{turn.model}</span>}
            {durationLabel && (
              <span className="response-duration">Total time · {durationLabel}</span>
            )}
            {tokensPerSecond !== undefined && (
              <span className="response-duration">{tokensPerSecond} tok/s</span>
            )}
          </div>
          {(onApplyDescription || (onApplyChecklist && proposedChecklist.length > 0)) && (
            <div className="agent-output-actions" role="toolbar" aria-label="Apply agent output">
              {onApplyDescription && (
                <button type="button" onClick={() => onApplyDescription(response)}>
                  Apply to Description
                </button>
              )}
              {onApplyChecklist && proposedChecklist.length > 0 && (
                <button type="button" onClick={() => onApplyChecklist(proposedChecklist)}>
                  + Add {proposedChecklist.length} to Checklist
                </button>
              )}
            </div>
          )}
        </footer>
      )}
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
            Submit answer
          </button>
        </form>
      )}
    </section>
  );
}

export function SessionPage({
  sessionId,
  embedded = false,
  awaitingAgentResponse = false,
  awaitingSince,
  expectedPrompt = '',
  onFirstResponse,
  allowMessage = false,
  onSessionMetadata,
  onAgentStateChange,
  onApplyAgentDescription,
  onApplyAgentChecklist,
  showStopControl = true,
  quickPrompts = [],
  modelSelector,
  messageModel,
}: {
  sessionId: string;
  embedded?: boolean;
  awaitingAgentResponse?: boolean;
  awaitingSince?: number | undefined;
  expectedPrompt?: string;
  onFirstResponse?: () => void;
  allowMessage?: boolean;
  onSessionMetadata?: (provider: string, model?: string) => void;
  onAgentStateChange?: (state: {
    executionStatus: string;
    pendingApprovals: number;
    activeSubagents: number;
  }) => void;
  onApplyAgentDescription?: (response: string) => void;
  onApplyAgentChecklist?: (items: string[]) => void;
  showStopControl?: boolean;
  quickPrompts?: string[];
  modelSelector?: ReactNode;
  messageModel?: { providerId: string; modelId: string; variant?: string } | undefined;
}) {
  const queryClient = useQueryClient();
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const conversationFeedRef = useRef<HTMLDivElement>(null);
  const messageTextareaRef = useRef<HTMLTextAreaElement>(null);
  const context = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => apiClient.getSessionContext(sessionId),
  });
  const taskId = context.data?.task.id;
  const approvals = useQuery({
    queryKey: ['approvals', sessionId],
    queryFn: () => apiClient.listSessionApprovals(sessionId),
  });
  const stop = useMutation({
    mutationFn: () => apiClient.stopSession(sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
  });
  const send = useMutation({
    mutationFn: () => apiClient.sendMessage(sessionId, messageDraft.trim(), messageModel),
    onSuccess: async () => {
      setMessageDraft('');
      if (messageTextareaRef.current) messageTextareaRef.current.style.height = 'auto';
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
      ]);
    },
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
  const allowAll = useMutation({
    mutationFn: async (approvalIds: string[]) => {
      const results = await Promise.allSettled(
        approvalIds.map((approvalId) =>
          apiClient.resolveApproval(approvalId, { kind: 'permission', decision: 'once' }),
        ),
      );
      return {
        approved: results.filter((result) => result.status === 'fulfilled').length,
        failed: results.filter((result) => result.status === 'rejected').length,
      };
    },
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
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
            ...(taskId
              ? [
                  queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
                  queryClient.invalidateQueries({ queryKey: ['tasks'] }),
                ]
              : []),
          ]);
        }
      } catch {
        /* Ignore malformed frames; EventSource will reconnect using Last-Event-ID. */
      }
    };
    return () => source.close();
  }, [queryClient, sessionId, taskId]);

  const turns = useMemo(() => groupProviderEvents(events.map(toProviderEvent)), [events]);
  const activeSubagentCount = runningSubagentCount(turns);
  useEffect(() => {
    if (!context.data) return;
    const model = [...turns].reverse().find((turn) => turn.model)?.model;
    onSessionMetadata?.(context.data.session.provider, model);
  }, [context.data, onSessionMetadata, turns]);
  const latestCompletedAssistantId = [...turns]
    .reverse()
    .find((turn) => turn.role === 'assistant' && turn.status === 'completed')?.id;
  useEffect(() => {
    if (!context.data) return;
    onAgentStateChange?.({
      executionStatus: activeSubagentCount > 0 ? 'running' : context.data.execution.status,
      pendingApprovals: approvals.data?.length ?? 0,
      activeSubagents: activeSubagentCount,
    });
  }, [activeSubagentCount, approvals.data, context.data, onAgentStateChange]);
  const permissionApprovals =
    approvals.data?.filter((approval) => approval.kind === 'permission') ?? [];
  const decisionApprovals =
    approvals.data?.filter((approval) => approval.kind === 'decision') ?? [];

  useEffect(() => {
    const prompt = awaitingAgentResponse ? expectedPrompt : '';
    if (!prompt.trim()) return;
    const normalizedPrompt = prompt.trim().replace(/\s+/g, ' ');
    const promptTurnIndex = turns.reduce(
      (lastIndex: number, turn: ConversationTurn, index: number) =>
        turn.role === 'user' &&
        (awaitingSince === undefined || (turn.startedAt ?? 0) >= awaitingSince) &&
        turn.parts.some(
          (part) =>
            part.type === 'text' &&
            (part.content ?? '').trim().replace(/\s+/g, ' ').includes(normalizedPrompt),
        )
          ? index
          : lastIndex,
      -1,
    );
    if (promptTurnIndex < 0) return;
    const hasAgentActivity = turns
      .slice(promptTurnIndex + 1)
      .some(
        (turn) =>
          turn.role === 'assistant' &&
          turn.parts.some(
            (part) =>
              (part.type === 'text' && Boolean(part.content?.trim())) ||
              (part.type === 'tool' &&
                Boolean(part.toolName || part.toolState || part.input || part.output)),
          ),
      );
    if (hasAgentActivity) onFirstResponse?.();
  }, [awaitingAgentResponse, awaitingSince, expectedPrompt, onFirstResponse, turns]);

  useEffect(() => {
    const prompt = awaitingAgentResponse ? expectedPrompt : '';
    if (turns.length === 0 || !prompt.trim()) return;
    const feed = conversationFeedRef.current;
    if (!feed) return;
    const scrollContainer = feed;
    const normalizedPrompt = prompt.trim().replace(/\s+/g, ' ');
    const matchingTurn = turns.reduce<ConversationTurn | undefined>(
      (lastMatch, turn) =>
        turn.role === 'user' &&
        (awaitingSince === undefined || (turn.startedAt ?? 0) >= awaitingSince) &&
        turn.parts.some(
          (part) =>
            part.type === 'text' &&
            (part.content ?? '').trim().replace(/\s+/g, ' ').includes(normalizedPrompt),
        )
          ? turn
          : lastMatch,
      undefined,
    );
    if (!matchingTurn) return;
    const message = Array.from(feed.querySelectorAll<HTMLElement>('[data-turn-id]')).find(
      (element) => element.getAttribute('data-turn-id') === matchingTurn.id,
    );
    if (message) {
      const top = message.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top;
      scrollContainer.scrollTo({ top: scrollContainer.scrollTop + top, behavior: 'auto' });
    }
  }, [awaitingAgentResponse, awaitingSince, expectedPrompt, turns]);

  useEffect(() => {
    const feed = conversationFeedRef.current;
    if (!feed || (turns.length === 0 && !awaitingAgentResponse && !approvals.data?.length)) return;
    // Wait until the conversation DOM has committed, then scroll after layout. The
    // second frame covers markdown/tool blocks whose dimensions settle one frame later.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => scrollConversationToBottom(feed, embedded));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [approvals.data, awaitingAgentResponse, embedded, turns]);

  useEffect(() => {
    const feed = conversationFeedRef.current;
    if (!feed || (turns.length === 0 && !awaitingAgentResponse && !approvals.data?.length)) return;
    // Keep the viewport pinned while streamed text/tool output changes its height.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => scrollConversationToBottom(feed, embedded));
    observer.observe(feed);
    for (const child of Array.from(feed.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [approvals.data?.length, awaitingAgentResponse, embedded, turns.length]);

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
    context.data.execution.status === 'running' ||
    context.data.execution.status === 'starting' ||
    activeSubagentCount > 0;
  const currentModel =
    [...turns].reverse().find((turn) => turn.model)?.model ?? context.data.session.provider;
  return (
    <main className={`page-shell session-shell${embedded ? ' embedded-session' : ''}`}>
      {!embedded && (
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
            <a className="topbar-settings-link mobile-only" href="/settings">
              Settings
            </a>
            <NotificationBell />
          </div>
        </header>
      )}
      <section className="session-content">
        {!embedded && (
          <a className="back-link" href={`/tasks/${context.data.task.id}`}>
            <ArrowLeft size={15} /> {context.data.task.title}
          </a>
        )}
        {!embedded ? (
          <div className="session-heading">
            <div>
              {context.data.execution.status !== 'completed' && (
                <p className="eyebrow">
                  OPENCODE SESSION · {context.data.execution.status.toUpperCase()}
                </p>
              )}
              <h1>{context.data.session.title}</h1>
            </div>
            {showStopControl && isRunning && (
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
        ) : null}
        <div
          className={`conversation-feed${embedded ? ' task-conversation-scroll' : ''}`}
          aria-live="polite"
          ref={conversationFeedRef}
        >
          {turns.every(
            (turn) =>
              !turn.parts.some(
                (part) =>
                  ((part.type === 'text' || part.type === 'reasoning') &&
                    Boolean(part.content?.trim())) ||
                  (part.type === 'tool' &&
                    Boolean(part.toolName || part.toolState || part.input || part.output)),
              ),
          ) && <div className="state-panel">Waiting for the agent to respond…</div>}
          {turns.map((turn) => (
            <TurnView
              key={turn.id}
              turn={
                activeSubagentCount > 0 &&
                turn.parts.some(
                  (part) =>
                    part.type === 'tool' &&
                    isSubagentTool(part.toolName) &&
                    ['running', 'in_progress', 'working'].includes(
                      (part.toolState ?? '').toLowerCase(),
                    ),
                )
                  ? { ...turn, status: 'streaming' }
                  : turn
              }
              {...(turn.id === latestCompletedAssistantId && onApplyAgentDescription
                ? { onApplyDescription: onApplyAgentDescription }
                : {})}
              {...(turn.id === latestCompletedAssistantId && onApplyAgentChecklist
                ? { onApplyChecklist: onApplyAgentChecklist }
                : {})}
            />
          ))}
          {awaitingAgentResponse && (
            <div
              className="agent-progress agent-response-progress"
              role="status"
              aria-live="polite"
            >
              <span className="agent-progress-spinner" aria-hidden="true" />
              <span>
                <strong>OpenCode is working</strong>
                <small>Waiting for the agent’s first response…</small>
              </span>
            </div>
          )}
          {permissionApprovals.length > 0 && (
            <section className="approval-group" aria-label="Pending permission requests">
              <header className="approval-group-heading">
                <div>
                  <strong>Permission requests</strong>
                  <span>{permissionApprovals.length} pending</span>
                </div>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={resolve.isPending || allowAll.isPending}
                  onClick={() =>
                    allowAll.mutate(permissionApprovals.map((approval) => approval.id))
                  }
                >
                  {allowAll.isPending ? 'Allowing…' : `Allow all (${permissionApprovals.length})`}
                </button>
              </header>
              <p className="approval-group-hint">
                Allows only these pending requests once. It does not change the persistent
                permission policy.
              </p>
              {permissionApprovals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  pending={resolve.isPending || allowAll.isPending}
                  onResolve={(resolution) =>
                    resolve.mutate({ approvalId: approval.id, resolution })
                  }
                />
              ))}
              {allowAll.isSuccess && allowAll.data.failed > 0 && (
                <p className="error-text">
                  Allowed {allowAll.data.approved}; {allowAll.data.failed} request(s) failed.
                  Pending requests have been refreshed.
                </p>
              )}
            </section>
          )}
          {decisionApprovals.map((approval) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              pending={resolve.isPending || allowAll.isPending}
              onResolve={(resolution) => resolve.mutate({ approvalId: approval.id, resolution })}
            />
          ))}
          {resolve.isError && (
            <p className="error-text">Approval failed: {resolve.error.message}</p>
          )}
        </div>
        {embedded && activeSubagentCount > 0 && (
          <div className="running-subagent-indicator" role="status" aria-live="polite">
            <span className="running-subagent-indicator-dot" aria-hidden="true" />
            {activeSubagentCount} {activeSubagentCount === 1 ? 'subagent' : 'subagents'} running
          </div>
        )}
        {embedded && allowMessage && (
          <form
            className="embedded-session-composer task-composer task-action-bar"
            onSubmit={(event) => {
              event.preventDefault();
              if (messageDraft.trim() && !send.isPending) send.mutate();
            }}
          >
            {quickPrompts.length > 0 && (
              <div className="agent-quick-prompts" role="toolbar" aria-label="Suggested prompts">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setMessageDraft(prompt)}
                    disabled={!isRunning || send.isPending}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
            <textarea
              id={`session-message-${sessionId}`}
              ref={messageTextareaRef}
              aria-label="Message the agent"
              rows={1}
              value={messageDraft}
              onChange={(event) => {
                setMessageDraft(event.target.value);
                event.currentTarget.style.height = 'auto';
                event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 112)}px`;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  if (messageDraft.trim() && !send.isPending) send.mutate();
                }
              }}
              placeholder="Steer the agent or add context…"
              disabled={send.isPending || !isRunning}
            />
            <div className="embedded-session-composer-actions task-composer-toolbar">
              {modelSelector ?? (
                <span className="task-composer-context" title={`Current model · ${currentModel}`}>
                  {currentModel}
                </span>
              )}
              {showStopControl && isRunning && (
                <button
                  className="button button-quiet button-compact"
                  type="button"
                  disabled={stop.isPending}
                  onClick={() => stop.mutate()}
                >
                  <CircleStop size={15} /> {stop.isPending ? 'Stopping…' : 'Stop'}
                </button>
              )}
              <button
                className="button button-primary button-compact"
                type="submit"
                aria-label="Send message"
                title="Send message (Enter)"
                disabled={!messageDraft.trim() || send.isPending || !isRunning}
              >
                {send.isPending ? '…' : <ArrowUp size={16} />}
              </button>
            </div>
            {send.isError && (
              <p className="error-text">Could not send message: {send.error.message}</p>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
