import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, FolderKanban, MoreHorizontal, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/api-client';
import { NotificationBell } from '../action-required/notification-bell';
export function ProjectListPage() {
  const queryClient = useQueryClient();
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'updated' | 'name' | 'created'>('updated');
  const [openProjectMenu, setOpenProjectMenu] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const projects = useQuery({ queryKey: ['projects'], queryFn: apiClient.listProjects });
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: apiClient.listWorkspaces,
  });
  const duplicateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const project of projects.data ?? []) {
      const key = project.name.trim().toLocaleLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [projects.data]);
  const visibleProjects = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (projects.data ?? [])
      .filter((project) =>
        `${project.name} ${project.workspaceId}`.toLocaleLowerCase().includes(query),
      )
      .sort((a, b) => {
        if (sort === 'name')
          return a.name.localeCompare(b.name) || b.updatedAt.getTime() - a.updatedAt.getTime();
        if (sort === 'created') return b.createdAt.getTime() - a.createdAt.getTime();
        return b.updatedAt.getTime() - a.updatedAt.getTime();
      });
  }, [projects.data, search, sort]);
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
  const deleteProject = useMutation({
    mutationFn: apiClient.deleteProject,
    onSuccess: async () => {
      setOpenProjectMenu(null);
      setDeleteError(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (cause: Error) => setDeleteError(cause.message),
  });
  function confirmDelete(project: (typeof visibleProjects)[number]) {
    setOpenProjectMenu(null);
    const confirmed = window.confirm(
      `Delete project “${project.name}”? This permanently deletes all tasks, labels, executions, sessions, approvals, and project history. This action cannot be undone.`,
    );
    if (!confirmed) return;
    setDeleteError(null);
    deleteProject.mutate(project.id);
  }
  function toggleProjectSelection(projectId: string) {
    setSelectedProjectIds((current) => {
      const next = new Set(current);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  }
  function toggleVisibleProjects() {
    const visibleIds = visibleProjects.map((project) => project.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedProjectIds.has(id));
    setSelectedProjectIds((current) => {
      const next = new Set(current);
      for (const id of visibleIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }
  async function confirmBulkDelete() {
    const selected = (projects.data ?? []).filter((project) => selectedProjectIds.has(project.id));
    if (selected.length === 0 || isBulkDeleting) return;
    const names = selected.map((project) => `• ${project.name}`).join('\n');
    const confirmed = window.confirm(
      `Permanently delete ${selected.length} selected project(s)?\n\n${names}\n\nAll tasks, labels, executions, sessions, approvals, and project history in these projects will be deleted. This cannot be undone.`,
    );
    if (!confirmed) return;
    setIsBulkDeleting(true);
    setDeleteError(null);
    const results = await Promise.allSettled(
      selected.map((project) => apiClient.deleteProject(project.id)),
    );
    const failed = results.flatMap((result, index) =>
      result.status === 'rejected' ? [selected[index]?.name ?? 'Unknown project'] : [],
    );
    setSelectedProjectIds((current) => {
      const next = new Set(current);
      for (let index = 0; index < results.length; index += 1) {
        const project = selected[index];
        if (results[index]?.status === 'fulfilled' && project) next.delete(project.id);
      }
      return next;
    });
    await queryClient.invalidateQueries({ queryKey: ['projects'] });
    setIsBulkDeleting(false);
    if (failed.length > 0) {
      setDeleteError(
        `Could not delete ${failed.length} project(s): ${failed.join(', ')}. They remain selected so you can retry.`,
      );
    } else {
      setIsSelecting(false);
      setSelectedProjectIds(new Set());
    }
  }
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
        {deleteError && (
          <p className="error-text" role="alert">
            Could not delete project: {deleteError}
          </p>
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
          <>
            <fieldset className="project-list-toolbar">
              <legend className="sr-only">Project list controls</legend>
              <label className="project-search-field">
                <span className="sr-only">Search projects</span>
                <input
                  type="search"
                  aria-label="Search projects"
                  placeholder="Search projects or workspaces…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <label className="project-sort-field">
                <span>Sort</span>
                <select
                  aria-label="Sort projects"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as typeof sort)}
                >
                  <option value="updated">Recently updated</option>
                  <option value="created">Recently created</option>
                  <option value="name">Name</option>
                </select>
              </label>
              <span className="project-result-count" aria-live="polite">
                {search.trim()
                  ? `${visibleProjects.length} of ${projects.data.length} projects`
                  : `${projects.data.length} projects`}
              </span>
              <button
                type="button"
                className="button button-quiet project-select-toggle"
                aria-pressed={isSelecting}
                onClick={() => {
                  setIsSelecting((current) => !current);
                  setSelectedProjectIds(new Set());
                }}
              >
                {isSelecting ? <X size={15} /> : <Check size={15} />}
                {isSelecting ? 'Cancel selection' : 'Select'}
              </button>
            </fieldset>
            {isSelecting && visibleProjects.length > 0 && (
              <fieldset
                className="project-bulk-toolbar"
                aria-label="Bulk project actions"
                style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              >
                <label className="project-select-all">
                  <input
                    type="checkbox"
                    checked={visibleProjects.every((project) => selectedProjectIds.has(project.id))}
                    onChange={toggleVisibleProjects}
                    aria-label="Select all visible projects"
                  />
                  Select all visible
                </label>
                <span>{selectedProjectIds.size} selected</span>
                <button
                  type="button"
                  className="button button-danger"
                  disabled={selectedProjectIds.size === 0 || isBulkDeleting}
                  onClick={() => void confirmBulkDelete()}
                >
                  <Trash2 size={15} />
                  {isBulkDeleting
                    ? 'Deleting…'
                    : `Delete ${selectedProjectIds.size || ''} projects`}
                </button>
              </fieldset>
            )}
            {visibleProjects.length === 0 ? (
              <div className="empty-state panel">
                <h2>No matching projects</h2>
                <p className="muted">Try another project name or workspace ID.</p>
                <button type="button" className="button button-quiet" onClick={() => setSearch('')}>
                  Clear search
                </button>
              </div>
            ) : (
              <div className="project-grid">
                {visibleProjects.map((project) => {
                  const sameNameCount =
                    duplicateCounts.get(project.name.trim().toLocaleLowerCase()) ?? 1;
                  return (
                    <div className="project-card-wrap" key={project.id}>
                      {isSelecting && (
                        <label className="project-card-select">
                          <input
                            type="checkbox"
                            checked={selectedProjectIds.has(project.id)}
                            onChange={() => toggleProjectSelection(project.id)}
                            aria-label={`Select ${project.name}`}
                          />
                        </label>
                      )}
                      <a className="project-card panel" href={`/projects/${project.id}/board`}>
                        <span className="project-icon">
                          <FolderKanban size={20} />
                        </span>
                        <span className="project-card-main">
                          <strong>{project.name}</strong>
                          {sameNameCount > 1 && (
                            <small className="project-duplicate-note">
                              {sameNameCount} records share this name · ID …{project.id.slice(-6)}
                            </small>
                          )}
                          <small>
                            {workspaces.isPending
                              ? 'Checking workspace…'
                              : workspaces.isError
                                ? 'Agent Host unavailable'
                                : workspaces.data?.some(
                                      (workspace) => workspace.workspaceId === project.workspaceId,
                                    )
                                  ? 'Workspace connected'
                                  : 'Workspace disconnected'}
                          </small>
                          <small>Created {project.createdAt.toLocaleDateString()}</small>
                        </span>
                        <ArrowUpRight className="project-arrow" size={18} />
                      </a>
                      {!isSelecting && (
                        <div className="project-card-actions">
                          <button
                            type="button"
                            className="project-card-menu-trigger"
                            aria-label={`More actions for ${project.name}`}
                            aria-haspopup="menu"
                            aria-expanded={openProjectMenu === project.id}
                            onClick={() =>
                              setOpenProjectMenu((current) =>
                                current === project.id ? null : project.id,
                              )
                            }
                          >
                            <MoreHorizontal size={18} />
                          </button>
                          {openProjectMenu === project.id && (
                            <div className="project-card-menu" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="project-delete-action"
                                disabled={deleteProject.isPending}
                                onClick={() => confirmDelete(project)}
                              >
                                <Trash2 size={15} /> Delete project
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
