// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
});
