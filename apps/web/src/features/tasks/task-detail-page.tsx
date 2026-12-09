import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { apiClient } from '../../lib/api-client';
import { SessionPage } from '../conversation/session-page';
export function TaskDetailPage({ taskId }: { taskId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // null inherits the model used by the latest session; an empty string explicitly selects Provider default.
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [followUpModelOpen, setFollowUpModelOpen] = useState(false);
  const followUpModelTriggerRef = useRef<HTMLButtonElement>(null);
  const followUpModelMenuRef = useRef<HTMLDivElement>(null);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [awaitingAgentResponse, setAwaitingAgentResponse] = useState(false);
  const [awaitingSince, setAwaitingSince] = useState<number | undefined>();
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [sessionMetadata, setSessionMetadata] = useState<{ provider: string; model?: string }>();
  const [agentPanelCollapsed, setAgentPanelCollapsed] = useState(false);
  const [taskPaneCollapsed, setTaskPaneCollapsed] = useState(false);
  const [taskDetailsCollapsed, setTaskDetailsCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(`forgelane:task-details-collapsed:${taskId}`) !== 'false';
    } catch {
      return true;
    }
  });
  const [mobilePanel, setMobilePanel] = useState<'task' | 'agent'>('task');
  const [descriptionEditing, setDescriptionEditing] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [checklistDraft, setChecklistDraft] = useState('');
  const [agentState, setAgentState] = useState({ executionStatus: 'idle', pendingApprovals: 0 });
  const task = useQuery({ queryKey: ['task', taskId], queryFn: () => apiClient.getTask(taskId) });
  useEffect(() => {
    setDescriptionDraft(task.data?.description ?? '');
  }, [task.data?.description]);
  const project = useQuery({
    queryKey: ['projects'],
    queryFn: apiClient.listProjects,
    select: (projects) => projects.find((item) => item.id === task.data?.projectId),
    enabled: task.isSuccess,
  });
  const updateSessionMetadata = useCallback((provider: string, model?: string) => {
    setSessionMetadata((current) =>
      current?.provider === provider && current.model === model
        ? current
        : { provider, ...(model ? { model } : {}) },
    );
  }, []);
  const models = useQuery({
    queryKey: ['models', taskId],
    queryFn: () => apiClient.listModels(taskId),
    enabled: task.isSuccess,
  });
  const activeSession = useQuery({
    queryKey: ['task-session', taskId],
    queryFn: () => apiClient.getTaskSession(taskId),
    enabled:
      (task.data?.status === 'in_progress' || task.data?.status === 'review') &&
      Boolean(task.data.currentExecutionId),
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        `forgelane:task-details-collapsed:${taskId}`,
        String(taskDetailsCollapsed),
      );
    } catch {
      // Storage may be unavailable; retain the in-memory preference for this visit.
    }
  }, [taskDetailsCollapsed, taskId]);
  const activeModelIdentity = sessionMetadata?.model?.split(' · ');
  const activeModelValue =
    activeModelIdentity && activeModelIdentity.length > 1
      ? `${activeModelIdentity[0]}/${activeModelIdentity.slice(1).join(' · ')}`
      : '';
  const effectiveSelectedModel = selectedModel ?? activeModelValue;
  const effectiveSelectedModelOption = models.data?.find(
    (model) => `${model.providerId}/${model.id}` === effectiveSelectedModel,
  );
  const effectiveSelectedModelLabel = effectiveSelectedModelOption
    ? `${effectiveSelectedModelOption.name} · ${effectiveSelectedModelOption.providerId}`
    : selectedModel === null && sessionMetadata?.model
      ? sessionMetadata.model
      : effectiveSelectedModel
        ? effectiveSelectedModel.replace('/', ' · ')
        : 'Provider default';
  const effectiveSelectedModelPayload = effectiveSelectedModel
    ? (() => {
        const [providerId, ...modelIdParts] = effectiveSelectedModel.split('/');
        const modelId = modelIdParts.join('/');
        return providerId && modelId ? { providerId, modelId } : undefined;
      })()
    : undefined;
  useEffect(() => {
    if (!followUpModelOpen) return;
    const dismissOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        followUpModelTriggerRef.current?.contains(target) ||
        followUpModelMenuRef.current?.contains(target)
      ) {
        return;
      }
      setFollowUpModelOpen(false);
      setModelSearch('');
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setFollowUpModelOpen(false);
      setModelSearch('');
      followUpModelTriggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', dismissOnOutsidePointer);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutsidePointer);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [followUpModelOpen]);
  const start = useMutation({
    onMutate: () => {
      setAwaitingAgentResponse(true);
      setAwaitingSince(Math.floor(Date.now() / 1000));
      setPendingPrompt(task.data?.description?.trim() || task.data?.title || '');
    },
    mutationFn: () => {
      return apiClient.startExecution(taskId, effectiveSelectedModelPayload);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['task', taskId] });
      if (result.session) {
        await queryClient.invalidateQueries({ queryKey: ['task-session', taskId] });
      }
    },
    onError: () => {
      setAwaitingAgentResponse(false);
      setAwaitingSince(undefined);
      setPendingPrompt('');
    },
  });
  const approve = useMutation({
    mutationFn: () => apiClient.approveReview(taskId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      ]);
      const projectId = task.data?.projectId;
      if (projectId) {
        await navigate({ to: '/projects/$projectId/board', params: { projectId } });
      }
    },
  });
  const requestChanges = useMutation({
    onMutate: () => {
      setAwaitingAgentResponse(true);
      setAwaitingSince(Math.floor(Date.now() / 1000));
      setPendingPrompt(reviewFeedback);
    },
    mutationFn: () => {
      return apiClient.requestChanges(taskId, reviewFeedback, effectiveSelectedModelPayload);
    },
    onSuccess: async () => {
      setReviewFeedback('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['task-session', taskId] }),
        ...(activeSession.data?.session.id
          ? [
              queryClient.invalidateQueries({
                queryKey: ['session', activeSession.data.session.id],
              }),
            ]
          : []),
      ]);
    },
    onError: () => {
      setAwaitingAgentResponse(false);
      setAwaitingSince(undefined);
      setPendingPrompt('');
    },
  });
  const updateTask = useMutation({
    mutationFn: (input: Parameters<typeof apiClient.updateTask>[1]) =>
      apiClient.updateTask(taskId, input),
    onSuccess: async (updated) => {
      queryClient.setQueryData(['task', taskId], updated);
      await queryClient.invalidateQueries({ queryKey: ['tasks', updated.projectId] });
      setDescriptionDraft(updated.description ?? '');
      setDescriptionEditing(false);
    },
  });
  const stopAgent = useMutation({
    mutationFn: () => {
      const sessionId = activeSession.data?.session.id;
      if (!sessionId) throw new Error('No active agent session');
      return apiClient.stopSession(sessionId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
        queryClient.invalidateQueries({ queryKey: ['task-session', taskId] }),
        ...(activeSession.data?.session.id
          ? [
              queryClient.invalidateQueries({
                queryKey: ['session', activeSession.data.session.id],
              }),
            ]
          : []),
      ]);
    },
  });
  const retryAgent = useMutation({
    mutationFn: () =>
      apiClient.requestChanges(
        taskId,
        'Retry the previous execution and continue working on the task.',
        effectiveSelectedModelPayload,
      ),
    onSuccess: async () => {
      setAwaitingAgentResponse(true);
      setAwaitingSince(Math.floor(Date.now() / 1000));
      setPendingPrompt('Retry the previous execution and continue working on the task.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
        queryClient.invalidateQueries({ queryKey: ['task-session', taskId] }),
      ]);
    },
  });
  const applyAgentDescription = useCallback(
    (response: string) => {
      if (response.trim()) updateTask.mutate({ description: response.trim() });
    },
    [updateTask.mutate],
  );
  const addChecklistItems = useCallback(
    (items: string[]) => {
      const existing = new Set(task.data?.checklist.map((item) => item.text.toLowerCase()) ?? []);
      const additions = items
        .map((text) => text.trim())
        .filter((text) => text && !existing.has(text.toLowerCase()))
        .map((text) => ({ id: crypto.randomUUID(), text, completed: false }));
      if (additions.length > 0) {
        updateTask.mutate({ checklist: [...(task.data?.checklist ?? []), ...additions] });
      }
    },
    [task.data?.checklist, updateTask.mutate],
  );
  const updateAgentState = useCallback(
    (state: { executionStatus: string; pendingApprovals: number }) => {
      setAgentState((current) =>
        current.executionStatus === state.executionStatus &&
        current.pendingApprovals === state.pendingApprovals
          ? current
          : state,
      );
    },
    [],
  );
  if (task.isPending)
    return (
      <main className="page-shell">
        <div className="state-panel">Loading task…</div>
      </main>
    );
  if (task.isError)
    return (
      <main className="page-shell">
        <div className="state-panel error-panel">Could not load task. {task.error.message}</div>
      </main>
    );
  const isAgentRunning =
    ['starting', 'running'].includes(agentState.executionStatus) ||
    start.isPending ||
    requestChanges.isPending ||
    awaitingAgentResponse;
  const isAgentError = ['failed', 'error', 'interrupted'].includes(agentState.executionStatus);
  const agentStatusLabel =
    agentState.pendingApprovals > 0
      ? 'Waiting for approval'
      : isAgentRunning
        ? 'Thinking · Running tools'
        : isAgentError
          ? 'Execution error'
          : ['completed', 'succeeded', 'success'].includes(agentState.executionStatus) ||
              task.data.status === 'review' ||
              task.data.status === 'done'
            ? 'Completed · Ready for review'
            : task.data.currentExecutionId
              ? 'Agent idle'
              : 'Idle · No execution';
  return (
    <main className="page-shell task-detail-shell task-workspace-page">
      <nav className="task-mobile-tabs" aria-label="Task workspace panels">
        <button
          type="button"
          className={mobilePanel === 'task' ? 'active' : ''}
          onClick={() => setMobilePanel('task')}
        >
          Task details
        </button>
        <button
          type="button"
          className={mobilePanel === 'agent' ? 'active' : ''}
          onClick={() => {
            setAgentPanelCollapsed(false);
            setMobilePanel('agent');
          }}
        >
          AI Agent
        </button>
      </nav>
      <div
        className={`task-workspace-grid${agentPanelCollapsed ? ' agent-collapsed' : ''}${taskPaneCollapsed ? ' task-pane-collapsed' : ''}`}
      >
        <section
          className={`task-context-panel${mobilePanel === 'task' ? ' mobile-active' : ''}`}
          aria-label="Task and context"
        >
          <header className="task-context-header">
            <div className="task-context-heading-top">
              <a className="back-link" href={`/projects/${task.data.projectId}/board`}>
                ← All tasks
              </a>
              <span className={`task-status-pill status-${task.data.status}`}>
                {task.data.status.replace('_', ' ').toUpperCase()}
              </span>
              <button
                type="button"
                className="task-pane-collapse-button"
                aria-label="Collapse Task pane"
                title="Collapse Task pane"
                onClick={() => {
                  setTaskPaneCollapsed(true);
                  setAgentPanelCollapsed(false);
                  setMobilePanel('agent');
                }}
              >
                ⇤
              </button>
            </div>
            <h1 className="task-title-heading">{task.data.title}</h1>
            <div className="task-mode-row">
              <span className={`task-mode-indicator${task.data.currentExecutionId ? ' ai' : ''}`}>
                {task.data.currentExecutionId ? '✦ AI Agent assigned' : '◦ Manual task'}
              </span>
              {!agentPanelCollapsed ? null : (
                <button
                  className="button button-quiet button-compact"
                  type="button"
                  aria-label="Expand AI workspace"
                  onClick={() => setAgentPanelCollapsed(false)}
                >
                  Expand AI workspace →
                </button>
              )}
            </div>
          </header>
          <div className="task-context-scroll">
            <section className="task-context-section" aria-labelledby="task-description-heading">
              <div className="task-section-heading">
                <div>
                  <h2 id="task-description-heading">Description</h2>
                  <p>Task context and acceptance criteria</p>
                </div>
                {!descriptionEditing && (
                  <button
                    type="button"
                    className="task-text-action"
                    onClick={() => setDescriptionEditing(true)}
                  >
                    Edit
                  </button>
                )}
              </div>
              {descriptionEditing ? (
                <div className="task-description-editor">
                  <textarea
                    aria-label="Task description in Markdown"
                    value={descriptionDraft}
                    onChange={(event) => setDescriptionDraft(event.target.value)}
                    rows={9}
                    maxLength={20_000}
                    placeholder="Describe the outcome, context and acceptance criteria…"
                  />
                  <div className="task-inline-actions">
                    <button
                      className="button button-quiet button-compact"
                      type="button"
                      onClick={() => {
                        setDescriptionDraft(task.data.description ?? '');
                        setDescriptionEditing(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="button button-primary button-compact"
                      type="button"
                      disabled={
                        updateTask.isPending || descriptionDraft === (task.data.description ?? '')
                      }
                      onClick={() => updateTask.mutate({ description: descriptionDraft || null })}
                    >
                      {updateTask.isPending ? 'Saving…' : 'Save description'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="task-description-content">
                  {task.data.description ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {task.data.description}
                    </ReactMarkdown>
                  ) : (
                    <p>No description yet. Add context so the agent knows what to deliver.</p>
                  )}
                </div>
              )}
            </section>
            <section className="task-context-section" aria-labelledby="task-checklist-heading">
              <div className="task-section-heading">
                <div>
                  <h2 id="task-checklist-heading">Checklist</h2>
                  <p>
                    {task.data.checklist.filter((item) => item.completed).length} of{' '}
                    {task.data.checklist.length} completed
                  </p>
                </div>
                <span className="task-section-count">{task.data.checklist.length}</span>
              </div>
              {task.data.checklist.length > 0 ? (
                <ul className="task-checklist">
                  {task.data.checklist.map((item) => (
                    <li key={item.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={item.completed}
                          disabled={updateTask.isPending}
                          onChange={(event) =>
                            updateTask.mutate({
                              checklist: task.data.checklist.map((candidate) =>
                                candidate.id === item.id
                                  ? { ...candidate, completed: event.target.checked }
                                  : candidate,
                              ),
                            })
                          }
                        />
                        <span className={item.completed ? 'completed' : ''}>{item.text}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="task-empty-hint">No checklist items yet.</p>
              )}
              <form
                className="task-checklist-add"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!checklistDraft.trim()) return;
                  addChecklistItems([checklistDraft]);
                  setChecklistDraft('');
                }}
              >
                <input
                  aria-label="New checklist item"
                  value={checklistDraft}
                  onChange={(event) => setChecklistDraft(event.target.value)}
                  placeholder="Add a checklist item…"
                  maxLength={500}
                />
                <button
                  type="submit"
                  className="button button-quiet button-compact"
                  disabled={!checklistDraft.trim() || updateTask.isPending}
                >
                  + Add
                </button>
              </form>
            </section>
            <section className="task-context-section" aria-labelledby="task-metadata-heading">
              <div className="task-section-heading">
                <div>
                  <h2 id="task-metadata-heading">Task details</h2>
                  <p>
                    {taskDetailsCollapsed ? 'Metadata hidden' : 'Execution and workspace metadata'}
                  </p>
                </div>
                <button
                  type="button"
                  className="task-text-action task-details-toggle"
                  aria-expanded={!taskDetailsCollapsed}
                  aria-controls="task-details-metadata"
                  onClick={() => setTaskDetailsCollapsed((collapsed) => !collapsed)}
                >
                  {taskDetailsCollapsed ? 'Show details' : 'Hide details'}
                </button>
              </div>
              {!taskDetailsCollapsed && (
                <div
                  className="task-context-meta task-context-meta-grid"
                  id="task-details-metadata"
                >
                  <span>Project · {project.data?.name ?? task.data.projectId.slice(0, 8)}</span>
                  {project.data?.workspaceId && <span>Workspace · {project.data.workspaceId}</span>}
                  <span>
                    Execution ·{' '}
                    {activeSession.data?.execution.status ?? task.data.status.replace('_', ' ')}
                  </span>
                  {sessionMetadata?.provider && <span>Provider · {sessionMetadata.provider}</span>}
                  {sessionMetadata?.model && <span>Model · {sessionMetadata.model}</span>}
                  {activeSession.data?.session && (
                    <span>Session · {activeSession.data.session.title}</span>
                  )}
                  <span>Task ID · {task.data.id.slice(0, 8)}</span>
                </div>
              )}
            </section>
            {updateTask.isError && (
              <p className="error-text" role="alert">
                Could not save task changes: {updateTask.error.message}
              </p>
            )}
          </div>
        </section>
        <section
          className={`agent-workspace${agentPanelCollapsed ? ' is-collapsed' : ''}${mobilePanel === 'agent' ? ' mobile-active' : ''}`}
          aria-label="AI Agent workspace"
        >
          <header className="agent-workspace-header">
            <div className="agent-workspace-title">
              <span className="agent-workspace-icon">✦</span>
              <div>
                <strong>AI Agent</strong>
                <span
                  className={`agent-state-label${isAgentRunning ? ' running' : ''}${isAgentError ? ' error' : ''}`}
                >
                  <i /> {agentStatusLabel}
                </span>
              </div>
            </div>
            <div className="agent-header-actions">
              {taskPaneCollapsed && (
                <button
                  type="button"
                  className="button button-quiet button-compact task-pane-expand-button"
                  aria-label="Expand Task pane"
                  onClick={() => {
                    setTaskPaneCollapsed(false);
                    setMobilePanel('task');
                  }}
                >
                  ← Task pane
                </button>
              )}
              {isAgentRunning && activeSession.data?.session && (
                <button
                  className="button button-quiet button-compact"
                  type="button"
                  disabled={stopAgent.isPending}
                  onClick={() => stopAgent.mutate()}
                >
                  {stopAgent.isPending ? 'Stopping…' : 'Stop'}
                </button>
              )}
              {isAgentError && task.data.status === 'review' && (
                <button
                  className="button button-quiet button-compact"
                  type="button"
                  disabled={retryAgent.isPending}
                  onClick={() => retryAgent.mutate()}
                >
                  {retryAgent.isPending ? 'Retrying…' : 'Retry'}
                </button>
              )}
              <button
                type="button"
                className="agent-collapse-button"
                aria-label="Collapse AI Agent workspace"
                title="Collapse AI Agent workspace"
                onClick={() => {
                  setAgentPanelCollapsed(true);
                  setTaskPaneCollapsed(false);
                }}
              >
                ⇥
              </button>
            </div>
          </header>
          {stopAgent.isError && (
            <p className="error-text">Could not stop agent: {stopAgent.error.message}</p>
          )}
          {retryAgent.isError && (
            <p className="error-text">Could not retry agent: {retryAgent.error.message}</p>
          )}
          <div className="task-session-scroll agent-stream-scroll">
            {task.data.status === 'open' && (
              <section className="execution-launch panel">
                <div>
                  <h2>Start agent execution</h2>
                  <p className="muted">
                    Choose a model, then ForgeLane will create an OpenCode session for this task.
                  </p>
                </div>
                <label className="model-field">
                  <span>Model</span>
                  <div className="model-combobox">
                    <button
                      type="button"
                      className="model-combobox-trigger"
                      ref={followUpModelTriggerRef}
                      aria-expanded={followUpModelOpen}
                      aria-haspopup="listbox"
                      disabled={models.isPending || models.isError}
                      onClick={() => {
                        setFollowUpModelOpen((open) => !open);
                        setModelSearch('');
                      }}
                    >
                      <span>
                        {selectedModel === null && models.isPending
                          ? 'Loading models…'
                          : effectiveSelectedModelLabel}
                      </span>
                      <span aria-hidden="true">▾</span>
                    </button>
                    {followUpModelOpen && (
                      <div className="model-combobox-menu" ref={followUpModelMenuRef}>
                        <input
                          aria-label="Search models"
                          value={modelSearch}
                          onChange={(event) => setModelSearch(event.target.value)}
                          placeholder="Search models…"
                        />
                        <div
                          className="model-combobox-options"
                          role="listbox"
                          aria-label="Available models"
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={!effectiveSelectedModel}
                            onClick={() => {
                              setSelectedModel('');
                              setFollowUpModelOpen(false);
                              setModelSearch('');
                            }}
                          >
                            Provider default
                          </button>
                          {models.data
                            ?.filter(
                              (model) =>
                                model.enabled &&
                                `${model.name} ${model.providerId} ${model.id}`
                                  .toLowerCase()
                                  .includes(modelSearch.toLowerCase()),
                            )
                            .map((model) => {
                              const value = `${model.providerId}/${model.id}`;
                              return (
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={effectiveSelectedModel === value}
                                  key={value}
                                  onClick={() => {
                                    setSelectedModel(value);
                                    setFollowUpModelOpen(false);
                                    setModelSearch('');
                                  }}
                                >
                                  {model.name} · {model.providerId}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                </label>
                {models.isError && (
                  <p className="error-text">Could not load models: {models.error.message}</p>
                )}
                {start.isError && (
                  <p className="error-text">Could not start execution: {start.error.message}</p>
                )}
                {start.isPending && (
                  <div className="agent-progress" role="status" aria-live="polite">
                    <span className="agent-progress-spinner" aria-hidden="true" />
                    <span>
                      <strong>Starting your agent session</strong>
                      <small>Connecting to OpenCode and sending the task…</small>
                    </span>
                  </div>
                )}
                {start.isSuccess && !start.data.session && (
                  <p className="muted">
                    An execution is already starting. Refresh this task shortly.
                  </p>
                )}
                <button
                  type="button"
                  className="button button-primary button-compact"
                  disabled={start.isPending || models.isPending || models.isError}
                  onClick={() => start.mutate()}
                >
                  {start.isPending ? 'Starting…' : 'Start session'}
                </button>
              </section>
            )}
            {task.data.status === 'in_progress' && (
              <section
                className="session-workspace review-workspace task-conversation-workspace task-conversation-region"
                aria-label="Conversation"
              >
                {task.data.currentExecutionId && activeSession.data?.session ? (
                  <SessionPage
                    sessionId={activeSession.data.session.id}
                    embedded
                    awaitingAgentResponse={awaitingAgentResponse}
                    awaitingSince={awaitingSince}
                    expectedPrompt={pendingPrompt}
                    allowMessage
                    messageModel={effectiveSelectedModelPayload}
                    modelSelector={
                      <div className="model-combobox task-composer-model-combobox">
                        <button
                          type="button"
                          className="model-combobox-trigger task-model-trigger"
                          aria-label={`Model for follow-up: ${effectiveSelectedModelLabel}`}
                          aria-expanded={followUpModelOpen}
                          aria-haspopup="listbox"
                          ref={followUpModelTriggerRef}
                          onClick={() => {
                            setModelSearch('');
                            setFollowUpModelOpen((open) => !open);
                          }}
                        >
                          <span>{effectiveSelectedModelLabel}</span>
                          <span aria-hidden="true">▾</span>
                        </button>
                        {followUpModelOpen && (
                          <div
                            className="model-combobox-menu task-model-combobox-portal"
                            ref={followUpModelMenuRef}
                          >
                            <input
                              aria-label="Search follow-up models"
                              value={modelSearch}
                              onChange={(event) => setModelSearch(event.target.value)}
                              placeholder="Search models…"
                            />
                            <div
                              className="model-combobox-options"
                              role="listbox"
                              aria-label="Available models"
                            >
                              <button
                                type="button"
                                role="option"
                                aria-selected={!effectiveSelectedModel}
                                onClick={() => {
                                  setSelectedModel('');
                                  setFollowUpModelOpen(false);
                                  setModelSearch('');
                                }}
                              >
                                Provider default
                              </button>
                              {models.data
                                ?.filter(
                                  (model) =>
                                    model.enabled &&
                                    `${model.name} ${model.providerId} ${model.id}`
                                      .toLowerCase()
                                      .includes(modelSearch.toLowerCase()),
                                )
                                .map((model) => {
                                  const value = `${model.providerId}/${model.id}`;
                                  return (
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={effectiveSelectedModel === value}
                                      key={value}
                                      onClick={() => {
                                        setSelectedModel(value);
                                        setFollowUpModelOpen(false);
                                        setModelSearch('');
                                      }}
                                    >
                                      {model.name} · {model.providerId}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </div>
                    }
                    showStopControl={false}
                    quickPrompts={[
                      'Break into checklist',
                      'Draft execution plan',
                      'Summarize next steps',
                    ]}
                    onSessionMetadata={updateSessionMetadata}
                    onAgentStateChange={updateAgentState}
                    onApplyAgentDescription={applyAgentDescription}
                    onApplyAgentChecklist={addChecklistItems}
                    onFirstResponse={() => {
                      setAwaitingAgentResponse(false);
                      setAwaitingSince(undefined);
                    }}
                  />
                ) : task.data.currentExecutionId ? (
                  <p className="muted">Loading the active session…</p>
                ) : (
                  <p className="muted">Waiting for the agent session to start…</p>
                )}
              </section>
            )}
            {task.data.status === 'review' && (
              <section
                className="session-workspace review-workspace task-conversation-workspace task-conversation-region"
                aria-label="Conversation"
              >
                {task.data.currentExecutionId ? (
                  activeSession.data?.session ? (
                    <SessionPage
                      sessionId={activeSession.data.session.id}
                      embedded
                      awaitingAgentResponse={awaitingAgentResponse}
                      awaitingSince={awaitingSince}
                      expectedPrompt={pendingPrompt}
                      allowMessage={false}
                      onAgentStateChange={updateAgentState}
                      onSessionMetadata={updateSessionMetadata}
                      onApplyAgentDescription={applyAgentDescription}
                      onApplyAgentChecklist={addChecklistItems}
                      onFirstResponse={() => {
                        setAwaitingAgentResponse(false);
                        setAwaitingSince(undefined);
                      }}
                    />
                  ) : (
                    <p className="muted">Loading the latest session…</p>
                  )
                ) : (
                  <p className="muted">No agent session is attached to this task.</p>
                )}
              </section>
            )}
            {task.data.status === 'review' && (
              <section
                className="review-panel task-review-panel task-composer task-action-bar"
                aria-label="Human review"
              >
                <form
                  className="review-editor task-composer-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (reviewFeedback.trim() && !requestChanges.isPending && !approve.isPending)
                      requestChanges.mutate();
                  }}
                >
                  <div
                    className="agent-quick-prompts"
                    role="toolbar"
                    aria-label="Review prompt suggestions"
                  >
                    {[
                      'Fix remaining issues',
                      'Clarify acceptance criteria',
                      'Summarize changes',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => setReviewFeedback(prompt)}
                        disabled={requestChanges.isPending || approve.isPending}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                  <div className="review-feedback-field">
                    <textarea
                      className="task-review-feedback"
                      aria-label="Review feedback"
                      rows={2}
                      value={reviewFeedback}
                      onChange={(event) => {
                        setReviewFeedback(event.target.value);
                        event.currentTarget.style.height = 'auto';
                        event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 112)}px`;
                      }}
                      placeholder="Ask for a change, clarification, or another improvement…"
                      disabled={approve.isPending || requestChanges.isPending}
                    />
                  </div>
                  <div className="review-composer-footer task-composer-toolbar">
                    <span className="task-composer-context">
                      Review the agent's work before approving.
                    </span>
                    <div className="review-model-field">
                      <div className="model-combobox">
                        <button
                          type="button"
                          className="model-combobox-trigger task-model-trigger"
                          aria-label={`Model for follow-up: ${effectiveSelectedModelLabel}`}
                          aria-expanded={followUpModelOpen}
                          aria-haspopup="listbox"
                          ref={followUpModelTriggerRef}
                          onClick={() => {
                            setModelSearch('');
                            setFollowUpModelOpen((open) => !open);
                          }}
                        >
                          <span>{effectiveSelectedModelLabel}</span>
                          <span aria-hidden="true">▾</span>
                        </button>
                        {followUpModelOpen && (
                          <div className="model-combobox-menu" ref={followUpModelMenuRef}>
                            <input
                              aria-label="Search follow-up models"
                              value={modelSearch}
                              onChange={(event) => setModelSearch(event.target.value)}
                              placeholder="Search models…"
                            />
                            <div
                              className="model-combobox-options"
                              role="listbox"
                              aria-label="Available models"
                            >
                              <button
                                type="button"
                                role="option"
                                aria-selected={!effectiveSelectedModel}
                                onClick={() => {
                                  setSelectedModel('');
                                  setFollowUpModelOpen(false);
                                  setModelSearch('');
                                }}
                              >
                                Provider default
                              </button>
                              {models.data
                                ?.filter(
                                  (model) =>
                                    model.enabled &&
                                    `${model.name} ${model.providerId} ${model.id}`
                                      .toLowerCase()
                                      .includes(modelSearch.toLowerCase()),
                                )
                                .map((model) => {
                                  const value = `${model.providerId}/${model.id}`;
                                  return (
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={effectiveSelectedModel === value}
                                      key={value}
                                      onClick={() => {
                                        setSelectedModel(value);
                                        setFollowUpModelOpen(false);
                                        setModelSearch('');
                                      }}
                                    >
                                      {model.name} · {model.providerId}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="review-composer-actions">
                      <button
                        className="button button-quiet button-compact"
                        type="button"
                        aria-label="Approve"
                        disabled={approve.isPending || requestChanges.isPending}
                        onClick={() => approve.mutate()}
                      >
                        {approve.isPending ? 'Approving…' : 'Approve & mark Done'}
                      </button>
                      <button
                        className="button button-primary button-compact"
                        type="submit"
                        disabled={
                          !reviewFeedback.trim() || approve.isPending || requestChanges.isPending
                        }
                      >
                        {requestChanges.isPending ? 'Starting agent…' : 'Request changes'}
                      </button>
                    </div>
                  </div>
                  {requestChanges.isPending && (
                    <div className="agent-progress" role="status">
                      <span className="agent-progress-spinner" aria-hidden="true" />
                      <span>
                        <strong>Resuming agent execution</strong>
                        <small>Handing your review feedback back to the agent…</small>
                      </span>
                    </div>
                  )}
                </form>
                {(approve.isError || requestChanges.isError) && (
                  <p className="error-text">
                    {approve.error?.message ?? requestChanges.error?.message}
                  </p>
                )}
              </section>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
