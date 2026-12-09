import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiClient } from '../../lib/api-client';
import { SessionPage } from '../conversation/session-page';
export function TaskDetailPage({ taskId }: { taskId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // null inherits the model used by the latest session; an empty string explicitly selects Provider default.
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [followUpModelOpen, setFollowUpModelOpen] = useState(false);
  const [followUpModelPosition, setFollowUpModelPosition] = useState({
    top: 0,
    left: 0,
    width: 240,
  });
  const followUpModelTriggerRef = useRef<HTMLButtonElement>(null);
  const followUpModelMenuRef = useRef<HTMLDivElement>(null);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [awaitingAgentResponse, setAwaitingAgentResponse] = useState(false);
  const [awaitingSince, setAwaitingSince] = useState<number | undefined>();
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [sessionMetadata, setSessionMetadata] = useState<{ provider: string; model?: string }>();
  const task = useQuery({ queryKey: ['task', taskId], queryFn: () => apiClient.getTask(taskId) });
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
  return (
    <main className="page-shell task-detail-shell">
      <section className="page-content task-detail-content">
        <header className="task-sticky-header">
          <div className="task-title-row">
            <a className="back-link" href={`/projects/${task.data.projectId}/board`}>
              ← Back to board
            </a>
            <span className={`task-status-pill status-${task.data.status}`}>
              {task.data.status.replace('_', ' ').toUpperCase()}
            </span>
            <h1 className="task-title-heading">{task.data.title}</h1>
          </div>
        </header>
        <details className="task-context">
          <summary>
            <span>Description & task details</span>
          </summary>
          <div className="task-context-content">
            <p className="muted task-description-prose">
              {task.data.description ?? 'No description provided.'}
            </p>
            <section className="task-context-meta" aria-label="Task execution metadata">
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
            </section>
          </div>
        </details>
        <div className="task-session-scroll">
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
                  onSessionMetadata={updateSessionMetadata}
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
                    onSessionMetadata={updateSessionMetadata}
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
              <section
                className="review-panel task-review-panel task-composer task-action-bar"
                aria-label="Human review"
              >
                <form
                  className="review-editor task-composer-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (reviewFeedback.trim() && !requestChanges.isPending && !approve.isPending) {
                      requestChanges.mutate();
                    }
                  }}
                >
                  <div className="review-feedback-field">
                    <textarea
                      className="task-review-feedback"
                      aria-label="Review feedback"
                      rows={1}
                      value={reviewFeedback}
                      onChange={(event) => setReviewFeedback(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          if (
                            reviewFeedback.trim() &&
                            !requestChanges.isPending &&
                            !approve.isPending
                          ) {
                            requestChanges.mutate();
                          }
                        }
                      }}
                      placeholder="Ask for a change, clarification, or another improvement…"
                      disabled={approve.isPending || requestChanges.isPending}
                    />
                  </div>
                  <div className="review-composer-footer task-composer-toolbar">
                    <div className="review-model-field">
                      <div className="model-combobox">
                        <button
                          type="button"
                          className="model-combobox-trigger task-model-trigger"
                          aria-label={`Model for follow-up: ${effectiveSelectedModelLabel}`}
                          aria-expanded={followUpModelOpen}
                          aria-haspopup="listbox"
                          onClick={() => {
                            if (followUpModelOpen) {
                              setFollowUpModelOpen(false);
                              return;
                            }
                            const bounds = followUpModelTriggerRef.current?.getBoundingClientRect();
                            if (bounds) {
                              setFollowUpModelPosition({
                                top: bounds.top - 5,
                                left: bounds.left,
                                width: Math.max(bounds.width, 240),
                              });
                            }
                            setModelSearch('');
                            setFollowUpModelOpen(true);
                          }}
                          ref={followUpModelTriggerRef}
                        >
                          <span>{effectiveSelectedModelLabel}</span>
                          <span aria-hidden="true">▾</span>
                        </button>
                        {followUpModelOpen &&
                          createPortal(
                            <div
                              className="model-combobox-menu task-model-combobox-portal"
                              ref={followUpModelMenuRef}
                              style={{
                                position: 'fixed',
                                top: followUpModelPosition.top,
                                left: followUpModelPosition.left,
                                width: followUpModelPosition.width,
                                transform: 'translateY(-100%)',
                              }}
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
                            </div>,
                            document.body,
                          )}
                      </div>
                    </div>
                    <div className="review-composer-actions">
                      <button
                        className="button button-quiet button-compact"
                        type="button"
                        disabled={approve.isPending || requestChanges.isPending}
                        onClick={() => approve.mutate()}
                      >
                        {approve.isPending ? 'Approving…' : 'Approve'}
                      </button>
                      <button
                        className="button button-primary button-compact"
                        type="submit"
                        title={
                          reviewFeedback.trim()
                            ? 'Request changes'
                            : 'Enter feedback to request changes'
                        }
                        disabled={
                          !reviewFeedback.trim() || approve.isPending || requestChanges.isPending
                        }
                      >
                        {requestChanges.isPending ? 'Starting agent…' : 'Request changes'}
                      </button>
                    </div>
                    {requestChanges.isPending && (
                      <div className="agent-progress" role="status" aria-live="polite">
                        <span className="agent-progress-spinner" aria-hidden="true" />
                        <span>
                          <strong>Sending feedback to OpenCode</strong>
                          <small>
                            Resuming the session and handing over your requested changes…
                          </small>
                        </span>
                      </div>
                    )}
                  </div>
                </form>
                {(approve.isError || requestChanges.isError) && (
                  <p className="error-text">
                    {approve.error?.message ?? requestChanges.error?.message}
                  </p>
                )}
              </section>
            </section>
          )}
        </div>
      </section>
    </main>
  );
}
