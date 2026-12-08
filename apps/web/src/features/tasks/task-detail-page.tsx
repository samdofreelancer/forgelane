import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
import { SessionPage } from '../conversation/session-page';
export function TaskDetailPage({ taskId }: { taskId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedModel, setSelectedModel] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [followUpModelOpen, setFollowUpModelOpen] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [reviewEditorOpen, setReviewEditorOpen] = useState(false);
  const [awaitingAgentResponse, setAwaitingAgentResponse] = useState(false);
  const [awaitingSince, setAwaitingSince] = useState<number | undefined>();
  const [pendingPrompt, setPendingPrompt] = useState('');
  const reviewFeedbackRef = useRef<HTMLTextAreaElement>(null);
  const task = useQuery({ queryKey: ['task', taskId], queryFn: () => apiClient.getTask(taskId) });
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
  const start = useMutation({
    onMutate: () => {
      setAwaitingAgentResponse(true);
      setAwaitingSince(Math.floor(Date.now() / 1000));
      setPendingPrompt(task.data?.description?.trim() || task.data?.title || '');
    },
    mutationFn: () => {
      const model = models.data?.find((item) => `${item.providerId}/${item.id}` === selectedModel);
      return apiClient.startExecution(
        taskId,
        model ? { providerId: model.providerId, modelId: model.id } : undefined,
      );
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
      setReviewEditorOpen(false);
    },
    mutationFn: () => {
      const model = models.data?.find((item) => `${item.providerId}/${item.id}` === selectedModel);
      return apiClient.requestChanges(
        taskId,
        reviewFeedback,
        model ? { providerId: model.providerId, modelId: model.id } : undefined,
      );
    },
    onSuccess: async () => {
      setReviewEditorOpen(false);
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
      setReviewEditorOpen(true);
    },
  });
  useEffect(() => {
    if (reviewEditorOpen) reviewFeedbackRef.current?.focus();
  }, [reviewEditorOpen]);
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
      <header className="topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <div className="topbar-actions">
          <a className="topbar-settings-link mobile-only" href="/settings">Settings</a>
          <NotificationBell />
        </div>
      </header>
      <section className="page-content task-detail-content">
        <header className="task-sticky-header">
          <a className="back-link" href={`/projects/${task.data.projectId}/board`}>
            ← Back to board
          </a>
          <div className="task-title-row">
            <div>
              <p className="eyebrow">
                TASK DETAIL · {task.data.status.replace('_', ' ').toUpperCase()}
              </p>
              <h1>{task.data.title}</h1>
            </div>
          </div>
        </header>
        <details className="task-context">
          <summary>
            <span>Description & task details</span>
          </summary>
          <div className="task-context-content">
            <p className="muted">{task.data.description ?? 'No description provided.'}</p>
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
                    aria-expanded={followUpModelOpen}
                    aria-haspopup="listbox"
                    disabled={models.isPending || models.isError}
                    onClick={() => {
                      setFollowUpModelOpen((open) => !open);
                      setModelSearch('');
                    }}
                  >
                    <span>
                      {selectedModel
                        ? (() => {
                            const selected = models.data?.find(
                              (model) => `${model.providerId}/${model.id}` === selectedModel,
                            );
                            return selected
                              ? `${selected.name} · ${selected.providerId}`
                              : selectedModel;
                          })()
                        : models.isPending
                          ? 'Loading models…'
                          : 'Provider default'}
                    </span>
                    <span aria-hidden="true">▾</span>
                  </button>
                  {followUpModelOpen && (
                    <div className="model-combobox-menu">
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
                          aria-selected={!selectedModel}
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
                                aria-selected={selectedModel === value}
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
                className="button button-primary"
                disabled={start.isPending || models.isPending}
                onClick={() => start.mutate()}
              >
                {start.isPending ? 'Starting…' : 'Start session'}
              </button>
            </section>
          )}
          {task.data.status === 'in_progress' && (
            <section className="execution-launch session-workspace review-workspace panel">
              <h2>Agent session</h2>
              {task.data.currentExecutionId && activeSession.data?.session ? (
                <SessionPage
                  sessionId={activeSession.data.session.id}
                  embedded
                  awaitingAgentResponse={awaitingAgentResponse}
                  awaitingSince={awaitingSince}
                  expectedPrompt={pendingPrompt}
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
              <section
                className="review-panel task-review-panel review-panel-disabled"
                aria-label="Human review"
              >
                <div className="review-bar">
                  <div className="review-bar-copy">
                    <p className="eyebrow">HUMAN REVIEW</p>
                    <strong>Available when the agent finishes</strong>
                  </div>
                  <div className="review-actions">
                    <button className="button button-primary" type="button" disabled>
                      Approve
                    </button>
                    <button className="button button-quiet" type="button" disabled>
                      Request changes
                    </button>
                  </div>
                </div>
              </section>
            </section>
          )}
          {task.data.status === 'review' && (
            <section className="execution-launch session-workspace review-workspace panel">
              {task.data.currentExecutionId ? (
                activeSession.data?.session ? (
                  <SessionPage
                    sessionId={activeSession.data.session.id}
                    embedded
                    awaitingAgentResponse={awaitingAgentResponse}
                    awaitingSince={awaitingSince}
                    expectedPrompt={pendingPrompt}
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
              <section className="review-panel task-review-panel">
                <div className="review-bar">
                  <div className="review-bar-copy">
                    <p className="eyebrow">HUMAN REVIEW</p>
                    <strong>Review agent output</strong>
                  </div>
                  <div className="review-actions">
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={approve.isPending || requestChanges.isPending}
                      onClick={() => approve.mutate()}
                    >
                      {approve.isPending ? 'Approving…' : 'Approve'}
                    </button>
                    <button
                      className="button button-quiet"
                      type="button"
                      disabled={approve.isPending || requestChanges.isPending}
                      aria-expanded={reviewEditorOpen}
                      onClick={() => setReviewEditorOpen((open) => !open)}
                    >
                      {reviewEditorOpen ? 'Close' : 'Request changes'}
                    </button>
                  </div>
                </div>
                {reviewEditorOpen && (
                  <div className="review-editor">
                    <label className="model-field">
                      <span>Review feedback</span>
                      <textarea
                        ref={reviewFeedbackRef}
                        rows={3}
                        value={reviewFeedback}
                        onChange={(event) => setReviewFeedback(event.target.value)}
                        placeholder="Describe what the agent should change…"
                      />
                    </label>
                    <label className="model-field">
                      <span>Model for follow-up</span>
                      <div className="model-combobox">
                        <button
                          type="button"
                          className="model-combobox-trigger"
                          aria-expanded={followUpModelOpen}
                          aria-haspopup="listbox"
                          onClick={() => setFollowUpModelOpen((open) => !open)}
                        >
                          <span>
                            {selectedModel
                              ? (() => {
                                  const selected = models.data?.find(
                                    (model) => `${model.providerId}/${model.id}` === selectedModel,
                                  );
                                  return selected
                                    ? `${selected.name} · ${selected.providerId}`
                                    : selectedModel;
                                })()
                              : 'Provider default'}
                          </span>
                          <span aria-hidden="true">▾</span>
                        </button>
                        {followUpModelOpen && (
                          <div className="model-combobox-menu">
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
                                aria-selected={!selectedModel}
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
                                      aria-selected={selectedModel === value}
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
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={
                        !reviewFeedback.trim() || approve.isPending || requestChanges.isPending
                      }
                      onClick={() => requestChanges.mutate()}
                    >
                      {requestChanges.isPending ? 'Sending feedback…' : 'Send feedback & continue'}
                    </button>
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
                )}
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
