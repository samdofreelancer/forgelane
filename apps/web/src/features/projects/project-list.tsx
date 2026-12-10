import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, FolderKanban, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
export function ProjectListPage() {
  const queryClient = useQueryClient();
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const projects = useQuery({ queryKey: ['projects'], queryFn: apiClient.listProjects });
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: apiClient.listWorkspaces,
  });
  useEffect(() => {
    if (!workspaceId && workspaces.data?.length === 1) {
      setWorkspaceId(workspaces.data[0]?.workspaceId ?? '');
    }
  }, [workspaceId, workspaces.data]);
  const createProject = useMutation({
    mutationFn: apiClient.createProject,
    onSuccess: async () => {
      setName('');
      setWorkspaceId('');
      setIsCreating(false);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspaceId) {
      setError('Connect an Agent Host workspace before creating a project.');
      return;
    }
    createProject.mutate({ name, workspaceId });
  }
  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/projects">
          <span className="brand-mark">F</span>
          <span>ForgeLane</span>
        </a>
        <span className="topbar-caption">AI coding workspace</span>
        <div className="topbar-actions">
          <a className="topbar-settings-link mobile-only" href="/settings">
            Settings
          </a>
          <NotificationBell />
        </div>
      </header>
      <section className="page-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">WORKSPACES</p>
            <h1>Your projects</h1>
            <p className="muted">A clear view of the work your agents are moving forward.</p>
          </div>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setIsCreating(true)}
          >
            <Plus size={17} /> New project
          </button>
        </div>
        {isCreating && (
          <form className="inline-create panel" onSubmit={submit}>
            <label htmlFor="project-name">Project name</label>
            <div className="inline-create-row">
              <input
                id="project-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Customer portal"
                required
                maxLength={120}
              />
              <label className="workspace-field" htmlFor="project-workspace">
                Repository workspace
              </label>
              <select
                id="project-workspace"
                value={workspaceId}
                onChange={(event) => setWorkspaceId(event.target.value)}
              >
                <option value="">Select a registered workspace</option>
                {workspaces.data?.map((workspace) => (
                  <option key={workspace.workspaceId} value={workspace.workspaceId}>
                    {workspace.workspaceId}
                  </option>
                ))}
              </select>
              <button
                className="button button-primary"
                type="submit"
                disabled={
                  createProject.isPending ||
                  workspaces.isPending ||
                  workspaces.isError ||
                  !workspaceId ||
                  !workspaces.data?.some((workspace) => workspace.workspaceId === workspaceId)
                }
              >
                {createProject.isPending ? 'Creating…' : 'Create project'}
              </button>
              <button
                className="button button-quiet"
                type="button"
                onClick={() => setIsCreating(false)}
              >
                Cancel
              </button>
            </div>
            {workspaces.isError && (
              <p className="error-text">
                Could not load registered workspaces: {workspaces.error.message}
              </p>
            )}
            {workspaces.isSuccess && workspaces.data.length === 0 && (
              <p className="error-text" role="alert">
                No workspaces are registered with Agent Host. Start or connect an Agent Host before
                creating a project.
              </p>
            )}
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
        {projects.isPending && <div className="state-panel">Loading projects…</div>}
        {projects.isError && (
          <div className="state-panel error-panel" role="alert">
            Could not load projects. {projects.error.message}
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void projects.refetch()}
            >
              Retry
            </button>
          </div>
        )}
        {projects.isSuccess && projects.data.length === 0 && (
          <div className="empty-state panel">
            <span className="empty-icon">
              <FolderKanban size={25} />
            </span>
            <h2>Start with a project</h2>
            <p className="muted">
              Create a workspace for a repository or a product you are building.
            </p>
            <button
              type="button"
              className="button button-primary"
              onClick={() => setIsCreating(true)}
            >
              <Plus size={17} /> Create your first project
            </button>
          </div>
        )}
        {projects.isSuccess && projects.data.length > 0 && (
          <div className="project-grid">
            {projects.data.map((project) => (
              <a
                className="project-card panel"
                href={`/projects/${project.id}/board`}
                key={project.id}
              >
                <span className="project-icon">
                  <FolderKanban size={20} />
                </span>
                <span className="project-card-main">
                  <strong>{project.name}</strong>
                  <small>
                    {workspaces.isPending
                      ? 'Checking workspace…'
                      : workspaces.isError
                        ? 'Agent Host unavailable'
                        : workspaces.data?.some((workspace) => workspace.workspaceId === project.workspaceId)
                          ? 'Workspace connected'
                          : 'Workspace disconnected'}
                  </small>
                </span>
                <ArrowUpRight className="project-arrow" size={18} />
              </a>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
