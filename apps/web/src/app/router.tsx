import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { BoardPage } from '../features/board/board-page';
import { ProjectListPage } from '../features/projects/project-list';
import { SettingsPage } from '../features/settings/settings-page';
import { TaskDetailPage } from '../features/tasks/task-detail-page';
import { AppShell } from './app-shell';
import { AuthGate } from './auth-gate';

const SessionPage = lazy(() =>
  import('../features/conversation/session-page').then((module) => ({
    default: module.SessionPage,
  })),
);

const rootRoute = createRootRoute({
  component: () => (
    <AuthGate>
      <AppShell>
        <Outlet />
      </AppShell>
    </AuthGate>
  ),
});
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ProjectListPage,
});
const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: ProjectListPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
});
const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/board',
  component: function ProjectBoardRoute() {
    const { projectId } = boardRoute.useParams();
    return <BoardPage projectId={projectId} />;
  },
});
const taskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks/$taskId',
  component: function TaskRoute() {
    const { taskId } = taskRoute.useParams();
    return <TaskDetailPage taskId={taskId} />;
  },
});
const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sessions/$sessionId',
  component: function SessionRoute() {
    const { sessionId } = sessionRoute.useParams();
    return (
      <Suspense
        fallback={
          <main className="page-shell">
            <div className="state-panel">Loading session…</div>
          </main>
        }
      >
        <SessionPage sessionId={sessionId} />
      </Suspense>
    );
  },
});
export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    projectsRoute,
    settingsRoute,
    boardRoute,
    taskRoute,
    sessionRoute,
  ]),
});
