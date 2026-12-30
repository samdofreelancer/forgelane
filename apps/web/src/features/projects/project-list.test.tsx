// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectListPage } from './project-list';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectListPage />
    </QueryClientProvider>,
  );
}

describe('project list', () => {
  it('loads projects and creates a project through the API', async () => {
    const projects = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'ForgeLane',
        workspaceId: 'workspace-main',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
    ];
    const createdProject = {
      ...projects[0],
      id: '22222222-2222-4222-8222-222222222222',
      name: 'New Project',
      workspaceId: 'workspace-main',
    };
    let hasCreated = false;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.includes('/api/workspaces'))
        return Promise.resolve(
          new Response(JSON.stringify([{ workspaceId: 'workspace-main' }]), { status: 200 }),
        );
      if (url === '/api/projects' && init?.method === 'POST') {
        hasCreated = true;
        return Promise.resolve(new Response(JSON.stringify(createdProject), { status: 201 }));
      }
      if (url === '/api/projects')
        return Promise.resolve(
          new Response(JSON.stringify([...projects, ...(hasCreated ? [createdProject] : [])]), {
            status: 200,
          }),
        );
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    expect(await screen.findByText('ForgeLane')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /new project/i }));
    fireEvent.change(screen.getByLabelText(/project name/i), {
      target: { value: 'New Project' },
    });
    expect(await screen.findByRole('option', { name: 'workspace-main' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/repository workspace/i), {
      target: { value: 'workspace-main' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));

    expect(await screen.findByText('New Project')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'New Project', workspaceId: 'workspace-main' }),
      }),
    );
  });

  it('shows a project as disconnected when its workspace is not registered with Agent Host', async () => {
    const project = {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Legacy project',
      workspaceId: 'workspace-smoke',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/action-required'))
        return Promise.resolve(new Response('[]', { status: 200 }));
      if (url.includes('/api/workspaces'))
        return Promise.resolve(
          new Response(JSON.stringify([{ workspaceId: 'workspace-main' }]), { status: 200 }),
        );
      if (url === '/api/projects')
        return Promise.resolve(new Response(JSON.stringify([project]), { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    expect(await screen.findByText('Legacy project')).toBeTruthy();
    expect(await screen.findByText('Workspace disconnected')).toBeTruthy();
  });

  it('requires confirmation before deleting a project and refreshes the list after deletion', async () => {
    const project = {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Disposable project',
      workspaceId: 'workspace-main',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    let deleted = false;
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `/api/projects/${project.id}` && init?.method === 'DELETE') {
        deleted = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url === '/api/projects')
        return Promise.resolve(
          new Response(JSON.stringify(deleted ? [] : [project]), { status: 200 }),
        );
      if (url === '/api/workspaces')
        return Promise.resolve(
          new Response(JSON.stringify([{ workspaceId: 'workspace-main' }]), { status: 200 }),
        );
      if (url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    expect(await screen.findByText('Disposable project')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Disposable project' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /delete project/i }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Disposable project'));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/44444444-4444-4444-8444-444444444444',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    expect(await screen.findByText('Start with a project')).toBeTruthy();
  });

  it('bulk deletes selected projects after one confirmation and refreshes the list', async () => {
    const firstProjectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secondProjectId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const projects = [
      {
        id: firstProjectId,
        name: 'Old sandbox',
        workspaceId: 'workspace-main',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
      {
        id: secondProjectId,
        name: 'Demo app',
        workspaceId: 'workspace-main',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      },
    ] as const;
    const deleted = new Set<string>();
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const project = projects.find((item) => url === `/api/projects/${item.id}`);
      if (project && init?.method === 'DELETE') {
        deleted.add(project.id);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url === '/api/projects')
        return Promise.resolve(
          new Response(JSON.stringify(projects.filter((item) => !deleted.has(item.id))), {
            status: 200,
          }),
        );
      if (url === '/api/workspaces')
        return Promise.resolve(
          new Response(JSON.stringify([{ workspaceId: 'workspace-main' }]), { status: 200 }),
        );
      if (url === '/api/action-required')
        return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('[]', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    expect(await screen.findByText('Old sandbox')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible projects' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete 2 projects' }));

    await waitFor(() => expect(deleted.size).toBe(2));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('Permanently delete 2 selected project(s)'),
    );
    expect(await screen.findByText('Start with a project')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/projects/${firstProjectId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/projects/${secondProjectId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('shows project count, filters by name or workspace, and makes genuine duplicate records distinguishable', async () => {
    const createdAt = new Date('2026-12-17T00:00:00.000Z').toISOString();
    const projects = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'ForgeLane',
        workspaceId: 'workspace-main',
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'ForgeLane',
        workspaceId: 'workspace-main',
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Payments',
        workspaceId: 'workspace-payments',
        createdAt,
        updatedAt: createdAt,
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/projects')
          return Promise.resolve(new Response(JSON.stringify(projects), { status: 200 }));
        if (url === '/api/workspaces')
          return Promise.resolve(
            new Response(
              JSON.stringify([
                { workspaceId: 'workspace-main' },
                { workspaceId: 'workspace-payments' },
              ]),
              { status: 200 },
            ),
          );
        if (url === '/api/action-required')
          return Promise.resolve(new Response('[]', { status: 200 }));
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    renderPage();
    expect(await screen.findByText('3 projects')).toBeTruthy();
    expect(screen.getAllByText(/2 records share this name/).length).toBe(2);
    expect(screen.getByText(/ID …111111/)).toBeTruthy();
    expect(screen.getByText(/ID …222222/)).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'payments' },
    });
    expect(screen.getByText('1 of 3 projects')).toBeTruthy();
    expect(screen.getByText('Payments')).toBeTruthy();
    expect(document.querySelectorAll('.project-grid .project-card strong')).toHaveLength(1);
    expect(document.querySelector('.project-grid .project-card strong')?.textContent).toBe(
      'Payments',
    );

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'missing' },
    });
    expect(await screen.findByText('No matching projects')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('3 projects')).toBeTruthy();
  });
});
