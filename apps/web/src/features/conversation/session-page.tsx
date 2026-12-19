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
import { apiClient } from '../../lib/api-client';
import { ApprovalCard } from '../action-required/approval-card';
import { NotificationBell } from '../action-required/notification-bell';
import { ModelCombobox } from '../tasks/model-combobox';

export { ApprovalCard };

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
  return (
    normalized === 'task' || normalized.includes('subagent') || normalized.includes('delegate')
  );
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

export function SessionPage({
  sessionId,
  embedded = false,
  awaitingAgentResponse = false,
  awaitingSince,
  expectedPrompt = '',
  onFirstResponse,
  allowMessage = true,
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
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const conversationFeedRef = useRef<HTMLDivElement>(null);
  const messageTextareaRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const context = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => apiClient.getSessionContext(sessionId),
  });
  const taskId = context.data?.task.id;
  const sessionKey = context.data?.session.id;
  const models = useQuery({
    queryKey: ['models', taskId],
    queryFn: () => apiClient.listModels(taskId as string),
    enabled: !modelSelector && Boolean(taskId),
  });
  const selectedModelPayload = selectedModel
    ? (() => {
        const [providerId, ...modelIdParts] = selectedModel.split('/');
        const modelId = modelIdParts.join('/');
        return providerId && modelId ? { providerId, modelId } : undefined;
      })()
    : undefined;
  const approvals = useQuery({
    queryKey: ['approvals', sessionId],
    queryFn: () => apiClient.listSessionApprovals(sessionId),
  });
  const stop = useMutation({
    mutationFn: () => apiClient.stopSession(sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
  });
  const send = useMutation({
    mutationFn: () =>
      apiClient.sendMessage(sessionId, messageDraft.trim(), messageModel ?? selectedModelPayload),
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
          event.eventType === 'session.execution.started' ||
          event.eventType === 'session.idle' ||
          event.eventType === 'session.error' ||
          event.eventType === 'session.execution.succeeded' ||
          event.eventType === 'session.execution.failed' ||
          event.eventType === 'session.execution.interrupted' ||
          event.eventType === 'session.execution.stopped' ||
          event.eventType === 'session.execution.cancelled'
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
  const latestAssistantTurn = [...turns].reverse().find((turn) => turn.role === 'assistant');
  useEffect(() => {
    if (!context.isError) return;
    onAgentStateChange?.({
      executionStatus: 'session_error',
      pendingApprovals: approvals.data?.length ?? 0,
      activeSubagents: 0,
    });
  }, [approvals.data, context.isError, onAgentStateChange]);
  const permissionApprovals =
    approvals.data?.filter((approval) => approval.kind === 'permission') ?? [];
  const decisionApprovals =
    approvals.data?.filter((approval) => approval.kind === 'decision') ?? [];
  const terminalEventTypes = new Set([
    'session.idle',
    'session.error',
    'session.execution.succeeded',
    'session.execution.failed',
    'session.execution.interrupted',
    'session.execution.stopped',
    'session.execution.cancelled',
  ]);
  const latestLifecycleEvent = [...events]
    .reverse()
    .find(
      (event) =>
        event.eventType === 'session.execution.started' || terminalEventTypes.has(event.eventType),
    );
  const latestTerminalEvent = [...events]
    .reverse()
    .find((event) => terminalEventTypes.has(event.eventType));
  const latestLifecycleEventIsTerminal = Boolean(
    latestLifecycleEvent && terminalEventTypes.has(latestLifecycleEvent.eventType),
  );
  const hasConversationActivityAfterTerminal = latestTerminalEvent
    ? events.some(
        (event) =>
          event.id > latestTerminalEvent.id &&
          (event.eventType.startsWith('message.') ||
            event.eventType.startsWith('session.tool.') ||
            event.eventType.startsWith('session.text.') ||
            event.eventType.startsWith('session.reasoning.') ||
            event.eventType === 'session.step.started' ||
            event.eventType === 'session.execution.started'),
      )
    : true;
  const latestAssistantTurnIsStreaming =
    latestAssistantTurn?.status === 'streaming' && hasConversationActivityAfterTerminal;
  const isTaskInReview = context.data?.task.status === 'review';
  const isRunning = Boolean(
    latestLifecycleEvent?.eventType === 'session.execution.started' ||
      latestAssistantTurnIsStreaming ||
      activeSubagentCount > 0 ||
      (!latestLifecycleEventIsTerminal &&
        ['running', 'starting'].includes(context.data?.execution.status ?? '')),
  );
  useEffect(() => {
    if (!context.data || context.isError) return;
    onAgentStateChange?.({
      executionStatus: isRunning ? 'running' : context.data.execution.status,
      pendingApprovals: approvals.data?.length ?? 0,
      activeSubagents: activeSubagentCount,
    });
  }, [
    activeSubagentCount,
    approvals.data,
    context.data,
    context.isError,
    isRunning,
    onAgentStateChange,
  ]);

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
    // Preserve an older reading position. Streaming updates may change turn height many
    // times; only keep the viewport pinned when the user was already at the bottom.
    if (!nearBottomRef.current) {
      setShowJumpToBottom(true);
      return;
    }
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
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) scrollConversationToBottom(feed, embedded);
    });
    observer.observe(feed);
    for (const child of Array.from(feed.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [approvals.data?.length, awaitingAgentResponse, embedded, turns.length]);

  useEffect(() => {
    if (!sessionKey) return;
    const feed = conversationFeedRef.current;
    if (!feed) return;
    const updateScrollPosition = () => {
      const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 80;
      nearBottomRef.current = nearBottom;
      if (nearBottom) setShowJumpToBottom(false);
    };
    feed.addEventListener('scroll', updateScrollPosition, { passive: true });
    updateScrollPosition();
    return () => feed.removeEventListener('scroll', updateScrollPosition);
  }, [sessionKey]);

  if (context.isPending)
    return embedded ? (
      <div className="task-agent-state" role="status" aria-live="polite">
        Loading active session…
      </div>
    ) : (
      <main className="page-shell">
        <div className="state-panel">Loading session…</div>
      </main>
    );
  if (context.isError) {
    const errorState = (
      <div className="task-agent-state error-panel" role="alert">
        <strong>Could not load session.</strong>
        <span>{context.error.message}</span>
        <button
          type="button"
          className="button button-quiet button-compact"
          onClick={() => void context.refetch()}
        >
          Retry
        </button>
      </div>
    );
    return embedded ? (
      errorState
    ) : (
      <main className="page-shell">
        <div className="state-panel error-panel">{errorState}</div>
      </main>
    );
  }
  const canSendFollowUp = context.data.session.provider === 'opencode';
  const terminalStatus = isTaskInReview
    ? 'review'
    : (latestTerminalEvent?.eventType ?? context.data.execution.status);
  const sessionStatusLabel = isRunning
    ? 'Agent working'
    : [
          'stopped',
          'session.execution.stopped',
          'session.execution.cancelled',
          'session.execution.interrupted',
        ].includes(terminalStatus)
      ? 'Stopped · Ready for follow-up'
      : ['failed', 'error', 'session.error', 'session.execution.failed'].includes(terminalStatus)
        ? 'Failed · Ready for follow-up'
        : [
              'completed',
              'succeeded',
              'success',
              'idle',
              'review',
              'session.idle',
              'session.execution.succeeded',
            ].includes(terminalStatus)
          ? 'Completed · Ready for follow-up'
          : 'Ready for follow-up';
  const currentModel = [...turns].reverse().find((turn) => turn.model)?.model ?? '';
  const currentModelLabel = currentModel || context.data.session.provider;
  const currentModelParts = currentModel.split(' · ');
  const currentModelValue =
    currentModelParts.length > 1
      ? `${currentModelParts[0]}/${currentModelParts.slice(1).join(' · ')}`
      : '';
  const effectiveModelValue = selectedModel ?? currentModelValue;
  const selectedModelOption = models.data?.find(
    (model) => `${model.providerId}/${model.id}` === effectiveModelValue,
  );
  const effectiveModelLabel = selectedModelOption
    ? `${selectedModelOption.name} · ${selectedModelOption.providerId}`
    : selectedModel === null
      ? currentModel || 'Provider default'
      : effectiveModelValue
        ? effectiveModelValue.replace('/', ' · ')
        : 'Provider default';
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
            <NotificationBell currentSessionId={sessionId} />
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
              <p className="session-status-label" role="status" aria-live="polite">
                {sessionStatusLabel}
              </p>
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
          id="approvals"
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
                  className="button button-quiet approval-bulk-action"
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
          {approvals.isError && (
            <div className="approval-load-error" role="alert">
              <span>Could not load pending requests. {approvals.error.message}</span>
              <button
                type="button"
                className="button button-quiet button-compact"
                onClick={() => void approvals.refetch()}
              >
                Retry
              </button>
            </div>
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
        {showJumpToBottom && (
          <button
            type="button"
            className="conversation-jump-to-bottom"
            onClick={() => {
              const feed = conversationFeedRef.current;
              if (feed) scrollConversationToBottom(feed, embedded);
              nearBottomRef.current = true;
              setShowJumpToBottom(false);
            }}
          >
            Jump to latest ↓
          </button>
        )}
        {embedded && activeSubagentCount > 0 && (
          <div className="running-subagent-indicator" role="status" aria-live="polite">
            <span className="running-subagent-indicator-dot" aria-hidden="true" />
            {activeSubagentCount} {activeSubagentCount === 1 ? 'subagent' : 'subagents'} running
          </div>
        )}
        {allowMessage && (
          <form
            className={`session-composer task-composer task-action-bar${embedded ? ' embedded-session-composer' : ''}`}
            onSubmit={(event) => {
              event.preventDefault();
              if (messageDraft.trim() && !send.isPending && canSendFollowUp) send.mutate();
            }}
          >
            {quickPrompts.length > 0 && (
              <div className="agent-quick-prompts" role="toolbar" aria-label="Suggested prompts">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setMessageDraft(prompt)}
                    disabled={!canSendFollowUp || send.isPending}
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
                  if (messageDraft.trim() && !send.isPending && canSendFollowUp) send.mutate();
                }
              }}
              placeholder="Steer the agent or add context…"
              disabled={send.isPending || !canSendFollowUp}
            />
            <div className="embedded-session-composer-actions task-composer-toolbar">
              {modelSelector ??
                (canSendFollowUp && models.isSuccess ? (
                  <ModelCombobox
                    models={models.data}
                    value={effectiveModelValue}
                    label={effectiveModelLabel}
                    onChange={setSelectedModel}
                    ariaLabel={`Model for follow-up: ${effectiveModelLabel}`}
                  />
                ) : (
                  <span
                    className="task-composer-context"
                    title={`Current model · ${currentModelLabel}`}
                  >
                    {currentModelLabel}
                  </span>
                ))}
              {embedded && showStopControl && isRunning && (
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
                disabled={!messageDraft.trim() || send.isPending || !canSendFollowUp}
              >
                {send.isPending ? '…' : <ArrowUp size={16} />}
              </button>
            </div>
            {!canSendFollowUp && (
              <p className="session-composer-hint" role="status">
                This provider does not support follow-up messages in ForgeLane.
              </p>
            )}
            {send.isError && (
              <p className="error-text" role="alert">
                Could not send message: {send.error.message}
              </p>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
