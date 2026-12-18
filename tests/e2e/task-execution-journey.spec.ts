import { expect, test } from '@playwright/test';

const projectId = '11111111-1111-4111-8111-111111111111';
const taskId = '22222222-2222-4222-8222-222222222222';
const sessionId = '44444444-4444-4444-8444-444444444444';
const approvalId = '55555555-5555-4555-8555-555555555555';

test('create task → start execution → resolve permission → request changes → approve', async ({
  page,
}) => {
  let taskStatus = 'open';
  let taskCreated = false;
  let approvalPending = true;
  let followUpRequested = false;
  let reviewFeedbackSent: unknown;
  let startPayload: unknown;
  const task = () => ({
    id: taskId,
    projectId,
    title: 'Implement authenticated API',
    description: 'Build the API and add tests',
    checklist: [],
    labels: [],
    dueDate: null,
    status: taskStatus,
    currentExecutionId: taskStatus === 'open' ? null : '33333333-3333-4333-8333-333333333333',
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  });

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/api/auth/session' && method === 'GET') return json({ authenticated: true });
    if (path === '/api/projects' && method === 'GET') {
      return json([
        {
          id: projectId,
          name: 'ForgeLane E2E',
          workspaceId: 'workspace-main',
          createdAt: task().createdAt,
          updatedAt: task().updatedAt,
        },
      ]);
    }
    if (path === `/api/projects/${projectId}` && method === 'GET') {
      return json({
        id: projectId,
        name: 'ForgeLane E2E',
        workspaceId: 'workspace-main',
        createdAt: task().createdAt,
        updatedAt: task().updatedAt,
      });
    }
    if (path === '/api/action-required' && method === 'GET') {
      return json(
        approvalPending
          ? [
              {
                id: approvalId,
                sessionId,
                sessionTitle: 'Implement authenticated API',
                kind: 'permission',
                title: 'bash',
                createdAt: '2026-12-05T00:00:00.000Z',
              },
            ]
          : [],
      );
    }
    if (path === `/api/projects/${projectId}/tasks` && method === 'GET') {
      return json(taskCreated ? [task()] : []);
    }
    if (path === `/api/projects/${projectId}/tasks` && method === 'POST') {
      taskCreated = true;
      return json(task(), 201);
    }
    if (path === `/api/tasks/${taskId}` && method === 'GET') return json(task());
    if (path === `/api/tasks/${taskId}/session` && method === 'GET') {
      return json({
        session: { id: sessionId, title: 'Implement authenticated API' },
        execution: { status: taskStatus === 'review' ? 'completed' : 'running' },
      });
    }
    if (path === `/api/tasks/${taskId}/models` && method === 'GET') {
      return json([{ id: 'gpt-6', providerId: 'openai', name: 'GPT-6', enabled: true }]);
    }
    if (path === `/api/tasks/${taskId}/executions` && method === 'POST') {
      taskStatus = 'in_progress';
      startPayload = request.postDataJSON();
      return json(
        {
          execution: { id: '33333333-3333-4333-8333-333333333333', status: 'running' },
          session: { id: sessionId },
          task: task(),
          alreadyRunning: false,
        },
        201,
      );
    }
    if (path === `/api/sessions/${sessionId}` && method === 'GET') {
      return json({
        session: { id: sessionId, title: 'Implement authenticated API', provider: 'opencode' },
        execution: {
          id: '33333333-3333-4333-8333-333333333333',
          status: taskStatus === 'review' ? 'completed' : 'running',
        },
        task: task(),
      });
    }
    if (path === `/api/sessions/${sessionId}/approvals` && method === 'GET') {
      return json(
        approvalPending
          ? [
              {
                id: approvalId,
                kind: 'permission',
                title: 'bash',
                payload: { data: { permission: 'bash' } },
                createdAt: '2026-12-05T00:00:00.000Z',
              },
            ]
          : [],
      );
    }
    if (path === `/api/approvals/${approvalId}/resolve` && method === 'POST') {
      approvalPending = false;
      taskStatus = 'review';
      return json({ approval: { id: approvalId, status: 'approved' }, alreadyResolved: false });
    }
    if (path === `/api/tasks/${taskId}/review/request-changes` && method === 'POST') {
      reviewFeedbackSent = request.postDataJSON();
      taskStatus = 'in_progress';
      followUpRequested = true;
      return json(
        {
          execution: { id: '66666666-6666-4666-8666-666666666666', status: 'running' },
          session: { id: sessionId, title: 'Implement authenticated API', provider: 'opencode' },
          task: task(),
          alreadyRunning: false,
        },
        201,
      );
    }
    if (path === `/api/tasks/${taskId}/review/approve` && method === 'POST') {
      taskStatus = 'done';
      return json(task());
    }
    if (path === `/api/sessions/${sessionId}/events`) {
      const isFollowUp = followUpRequested;
      if (isFollowUp) taskStatus = 'review';
      const frames = [
        {
          id: 1,
          eventType: 'message.updated',
          createdAt: '2026-12-05T00:00:01.000Z',
          payload: { data: { info: { id: 'assistant-message', role: 'assistant' } } },
        },
        {
          id: 2,
          eventType: 'message.part.updated',
          createdAt: '2026-12-05T00:00:02.000Z',
          payload: {
            data: {
              info: {
                id: isFollowUp ? 'follow-up-assistant' : 'assistant-message',
                role: 'assistant',
              },
              part: {
                id: isFollowUp ? 'follow-up-part' : 'assistant-part',
                messageID: isFollowUp ? 'follow-up-assistant' : 'assistant-message',
                type: 'text',
                text: isFollowUp
                  ? 'Follow-up changes are ready for review.'
                  : 'Implementation is ready for review.',
              },
            },
          },
        },
        {
          id: 3,
          eventType: 'session.idle',
          createdAt: '2026-12-05T00:00:03.000Z',
          payload: { data: { sessionID: sessionId } },
        },
      ];
      const body = frames
        .map((event) => `id: ${event.id}\nevent: message\ndata: ${JSON.stringify(event)}\n\n`)
        .join('');
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body });
    }
    return json({ error: `Unhandled E2E API request: ${method} ${path}` }, 500);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/projects/${projectId}/board`);
  await page.getByRole('button', { name: /new task/i }).click();
  await page.getByLabel(/task title/i).fill('Implement authenticated API');
  await page.getByLabel(/description/i).fill('Build the API and add tests');
  await page.getByRole('button', { name: /create task/i }).click();
  await page.getByRole('button', { name: /Open task Implement authenticated API/ }).click();
  await page.getByRole('link', { name: /Open task workspace/ }).click();

  await expect(page.getByRole('heading', { name: 'Implement authenticated API' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit card' })).toBeVisible();
  await page.getByRole('button', { name: 'Close task details' }).click();
  await page.getByRole('button', { name: 'AI Agent' }).click();
  await page.getByRole('button', { name: 'Model' }).click();
  await page.getByRole('option', { name: /GPT-6/ }).click();
  await page.getByRole('button', { name: /start session/i }).click();
  await expect
    .poll(() => startPayload)
    .toEqual({ model: { providerId: 'openai', modelId: 'gpt-6' } });
  await expect(page.getByText('Implementation is ready for review.')).toBeVisible();
  await expect(page.getByText('Implementation is ready for review.')).toBeVisible();
  await expect(page.getByPlaceholder('Message the agent…')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Session model' })).toHaveCount(0);

  await page.getByRole('button', { name: /Action Required/ }).click();
  await expect(page.getByRole('dialog', { name: 'Action Required' })).toBeVisible();
  await page.getByRole('link', { name: 'Open session' }).click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${sessionId}`));
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('Permission required')).toHaveCount(0);
  await page.getByRole('link', { name: 'Implement authenticated API', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Task and context' }).getByText('REVIEW', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'AI Agent' }).click();

  // Exercise the dedicated session scroller with a long thread at mobile and desktop sizes.
  await page.locator('.conversation-feed').evaluate((feed) => {
    for (let index = 0; index < 24; index += 1) {
      const turn = document.createElement('article');
      turn.className = 'conversation-turn assistant';
      turn.textContent = `Long thread fixture ${index}: ${'Agent output '.repeat(18)}`;
      feed.append(turn);
    }
  });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const layout = await page.locator('.task-session-scroll').evaluate((scroller) => {
      const feed = scroller.querySelector('.conversation-feed');
      const shell = document.querySelector('.task-detail-shell');
      const agentHeader = shell?.querySelector('.agent-workspace-header');
      const review = scroller.querySelector('.task-review-panel');
      const agentHeaderTopBefore = agentHeader?.getBoundingClientRect().top;
      if (feed) feed.scrollTop = feed.scrollHeight;
      const scrollRect = scroller.getBoundingClientRect();
      const reviewRect = review?.getBoundingClientRect();
      return {
        documentHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        sessionHasOverflow: Boolean(feed && feed.scrollHeight > feed.clientHeight),
        sessionScrollTop: feed?.scrollTop ?? 0,
        agentHeaderTop: agentHeader?.getBoundingClientRect().top,
        agentHeaderTopBefore,
        reviewBottom: reviewRect?.bottom,
        sessionBottom: scrollRect.bottom,
      };
    });
    expect(layout.documentHeight).toBeLessThanOrEqual(layout.viewportHeight);
    expect(layout.sessionHasOverflow).toBe(true);
    expect(layout.sessionScrollTop).toBeGreaterThan(0);
    expect(layout.agentHeaderTop).toBe(layout.agentHeaderTopBefore);
    expect(Math.abs((layout.reviewBottom ?? 0) - layout.sessionBottom)).toBeLessThanOrEqual(10);
  }

  await page
    .getByLabel('Review feedback')
    .fill('Please add an integration test for the retry path.');
  await page.getByRole('button', { name: 'Model for follow-up' }).click();
  await page.getByRole('option', { name: /GPT-6/ }).click();
  const expandedReviewLayout = await page.locator('.task-session-scroll').evaluate((scroller) => {
    const review = scroller.querySelector('.task-review-panel');
    scroller.scrollTop = scroller.scrollHeight;
    return {
      documentHeight: document.documentElement.scrollHeight,
      viewportHeight: window.innerHeight,
      reviewBottom: review?.getBoundingClientRect().bottom,
      sessionBottom: scroller.getBoundingClientRect().bottom,
    };
  });
  expect(expandedReviewLayout.documentHeight).toBeLessThanOrEqual(
    expandedReviewLayout.viewportHeight,
  );
  expect(
    Math.abs((expandedReviewLayout.reviewBottom ?? 0) - expandedReviewLayout.sessionBottom),
  ).toBeLessThanOrEqual(10);
  await page.getByRole('button', { name: /request changes/i }).click();
  await expect
    .poll(() => reviewFeedbackSent)
    .toEqual({
      feedback: 'Please add an integration test for the retry path.',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });
  await page.reload();
  await expect(page.getByText('Follow-up changes are ready for review.')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Task and context' }).getByText('REVIEW', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/board`));
  await expect(
    page
      .getByLabel('Done tasks')
      .getByRole('button', { name: /Open task Implement authenticated API/ }),
  ).toBeVisible();
});
