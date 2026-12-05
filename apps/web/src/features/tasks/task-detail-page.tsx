import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { apiClient } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
export function TaskDetailPage({ taskId }: { taskId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedModel, setSelectedModel] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const task = useQuery({ queryKey: ['task', taskId], queryFn: () => apiClient.getTask(taskId) });
  const models = useQuery({
    queryKey: ['models', taskId],
    queryFn: () => apiClient.listModels(taskId),
    enabled: task.isSuccess,
  });
  const activeSession = useQuery({
    queryKey: ['task-session', taskId],
    queryFn: () => apiClient.getTaskSession(taskId),
    enabled: task.data?.status === 'in_progress' && Boolean(task.data.currentExecutionId),
  });
  const start = useMutation({
    mutationFn: () => {
      const model = models.data?.find((item) => `${item.providerId}/${item.id}` === selectedModel);
      return apiClient.startExecution(
        taskId,
        model ? { providerId: model.providerId, modelId: model.id } : undefined,
      );
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['task', taskId] });
      if (result.session)
        await navigate({ to: '/sessions/$sessionId', params: { sessionId: result.session.id } });
    },
  });
  const approve = useMutation({
    mutationFn: () => apiClient.approveReview(taskId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      ]);
    },
  });
  const requestChanges = useMutation({
    mutationFn: () => {
      const model = models.data?.find((item) => `${item.providerId}/${item.id}` === selectedModel);
      return apiClient.requestChanges(
        taskId,
        reviewFeedback,
        model ? { providerId: model.providerId, modelId: model.id } : undefined,
      );
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      if (result.session)
        await navigate({ to: '/sessions/$sessionId', params: { sessionId: result.session.id } });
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
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <NotificationBell />
      </header>
      <section className="page-content">
        <a className="back-link" href={`/projects/${task.data.projectId}/board`}>
          ← Back to board
        </a>
        <p className="eyebrow">TASK DETAIL · {task.data.status.replace('_', ' ').toUpperCase()}</p>
        <h1>{task.data.title}</h1>
        <p className="muted">{task.data.description ?? 'No description provided.'}</p>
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
              <input
                value={modelSearch}
                onChange={(event) => setModelSearch(event.target.value)}
                placeholder="Search models…"
              />
              <select
                value={selectedModel}
                onChange={(event) => setSelectedModel(event.target.value)}
                disabled={models.isPending || !models.data?.length}
              >
                <option value="">Provider default</option>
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
            {models.isError && (
              <p className="error-text">Could not load models: {models.error.message}</p>
            )}
            {start.isError && (
              <p className="error-text">Could not start execution: {start.error.message}</p>
            )}
            {start.isSuccess && !start.data.session && (
              <p className="muted">An execution is already starting. Refresh this task shortly.</p>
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
        {task.data.status === 'in_progress' && task.data.currentExecutionId && (
          <section className="execution-launch panel">
            <h2>Execution in progress</h2>
            {activeSession.data?.session ? (
              <a
                className="button button-primary"
                href={`/sessions/${activeSession.data.session.id}`}
              >
                Open session
              </a>
            ) : (
              <p className="muted">Resolving the active session…</p>
            )}
          </section>
        )}
        {task.data.status === 'review' && (
          <section className="review-panel panel">
            <div>
              <p className="eyebrow">HUMAN REVIEW</p>
              <h2>Review agent output</h2>
              <p className="muted">
                Approve to finish this task, or request changes to start another execution for the
                same task.
              </p>
            </div>
            <label className="model-field">
              <span>Review feedback</span>
              <textarea
                rows={4}
                value={reviewFeedback}
                onChange={(event) => setReviewFeedback(event.target.value)}
                placeholder="What should the agent change?"
              />
            </label>
            <label className="model-field">
              <span>Model for follow-up</span>
              <input
                value={modelSearch}
                onChange={(event) => setModelSearch(event.target.value)}
                placeholder="Search models…"
              />
              <select
                value={selectedModel}
                onChange={(event) => setSelectedModel(event.target.value)}
              >
                <option value="">Provider default</option>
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
            {(approve.isError || requestChanges.isError) && (
              <p className="error-text">
                {approve.error?.message ?? requestChanges.error?.message}
              </p>
            )}
            <div className="review-actions">
              <button
                className="button button-primary"
                type="button"
                disabled={approve.isPending || requestChanges.isPending}
                onClick={() => approve.mutate()}
              >
                {approve.isPending ? 'Approving…' : 'Approve · Done'}
              </button>
              <button
                className="button button-quiet"
                type="button"
                disabled={!reviewFeedback.trim() || approve.isPending || requestChanges.isPending}
                onClick={() => requestChanges.mutate()}
              >
                {requestChanges.isPending ? 'Starting follow-up…' : 'Request changes'}
              </button>
            </div>
          </section>
        )}
      </section>
    </main>
  );
}
