# ForgeLane MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a usable ForgeLane Web App that manages coding tasks and drives a complete OpenCode execution, conversation, approval, and human review workflow.

**Architecture:** Build a TypeScript modular monolith for the Web/API and a separately running Agent Host with an explicit authenticated contract. PostgreSQL is the product source of truth; the Host talks to OpenCode through its supported SDK/API and forwards durable events to the Server. The browser uses REST for commands/queries and SSE for replayable live updates.

**Tech Stack:** Node.js 22 LTS, Bun workspaces/tooling, TypeScript, React/Vite, Tailwind/shadcn, TanStack Router/Query, Fastify, Zod, PostgreSQL, Drizzle, Vitest, Testcontainers, Playwright, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-05-forgelane-product-design.md`

## Global Constraints

- OpenCode is the only execution provider in this MVP; keep provider-specific semantics behind the adapter.
- Task statuses are `Open`, `In Progress`, `Review`, `Monitoring`, and `Done`.
- `Open → In Progress` only occurs when a user starts an execution.
- Agent completion/stop requests `Review`; only human approval may move `Review → Done`.
- Request Changes moves `Review → In Progress`, continuing the session when supported or creating a new execution otherwise.
- Action Required is a global inbox, not a task status; permission/decision waits do not change task status.
- PostgreSQL owned by ForgeLane is the source of truth; never use OpenCode's internal database as product storage.
- Server must not directly access arbitrary workspace files or execute arbitrary shell commands; those capabilities belong to the Agent Host.
- Conversation turns group provider events; do not render each event as a separate assistant message.
- Persist normalized conversation records and raw provider events; SSE must support durable IDs, replay, and deduplication.
- Use TDD: write a failing test, run it and observe the expected failure, implement the minimum, rerun focused tests, then run the relevant broader suite.
- Do not commit unless the product owner explicitly asks for commits.

## Review Focus

- Duplicate/out-of-order provider events must not create duplicate conversation parts or regress execution state.
- Host disconnect/restart during an active execution must leave durable state recoverable and must not leave the UI indefinitely Working.
- A permission/decision request resolved concurrently with provider disconnection must not remain actionable or be resolved twice.
- Invalid lifecycle transitions and repeated user commands must be rejected idempotently without corrupting task state.
- Untrusted workspace paths, Host credentials, and provider payloads must not cross the Server/Host boundary without validation and authorization.

---

## File Structure

Create the monorepo with these initial ownership boundaries; add files only when a task needs them.

```text
apps/web/src/{app,routes,features,components}/
apps/server/src/{http,modules,events}/
apps/host/src/{runtime,workspace,providers}/
packages/domain/src/{project,task,execution}/
packages/contracts/src/{http,host,events}/
packages/conversation/src/
packages/agent-core/src/
packages/opencode-adapter/src/
packages/database/src/{schema,migrations,repositories}/
packages/config/
tests/{integration,e2e}/
```

### Task 1: Repository and Tooling Foundation

**Files:**
- Create: `package.json`, `bunfig.toml`, `tsconfig.base.json`, `biome.json`, `.gitignore`
- Create: `apps/web/package.json`, `apps/server/package.json`, `apps/host/package.json`
- Create: `packages/domain/package.json`, `packages/contracts/package.json`, `packages/config/package.json`
- Create: `vitest.config.ts (projects-based config; avoids deprecated workspace API)`, `playwright.config.ts`, `.github/workflows/ci.yml`
- Create: `docs/architecture/0001-modular-monolith-agent-host.md`
- Test: `tests/tooling/workspace.test.ts`

**Interfaces:**
- Root scripts: `typecheck`, `lint`, `test`, `test:integration`, `test:e2e`, `dev`, `build`.
- Workspace package names use `@forgelane/*`; app packages use `@forgelane/web`, `@forgelane/server`, `@forgelane/host`.

- [x] **Step 1: Write failing workspace contract tests**

Test that root workspace metadata declares all three apps and shared packages, and that required scripts exist.

- [x] **Step 2: Run the tests and verify the expected failure**

Run: `bun run test -- tests/tooling/workspace.test.ts`
Expected: FAIL because the workspace manifest and scripts do not exist.

- [x] **Step 3: Install/use Bun and create the workspace foundation**

Use the official Bun installer if Bun is absent; pin the selected Bun version in project documentation. Create manifests, strict TypeScript settings, formatting/lint configuration, and CI checks. Keep Node 22 as the production runtime.

- [x] **Step 4: Run workspace tests and static checks**

Run: `bun run test -- tests/tooling/workspace.test.ts` and `bun run typecheck`.
Expected: PASS; all workspace packages resolve without circular dependencies.

### Task 2: Domain Model and Task Lifecycle

**Files:**
- Create: `packages/domain/src/task/task.ts`
- Create: `packages/domain/src/task/task-status.ts`
- Create: `packages/domain/src/task/task-transition.ts`
- Create: `packages/domain/src/execution/execution.ts`
- Create: `packages/domain/src/project/project.ts`
- Create: `packages/domain/src/index.ts`
- Test: `packages/domain/src/task/task-transition.test.ts`
- Test: `packages/domain/src/execution/execution.test.ts`

**Interfaces:**
- `TaskStatus = 'open' | 'in_progress' | 'review' | 'monitoring' | 'done'`.
- `transitionTask(task: Task, command: TaskCommand): Result<Task, DomainError>`.
- `TaskCommand = { type: 'start_execution'; executionId: string } | { type: 'agent_completed' } | { type: 'agent_stopped' } | { type: 'approve_review' } | { type: 'request_changes' } | { type: 'set_monitoring' }`.
- `Execution` records `id`, `taskId`, `provider`, `status`, `startedAt`, and nullable `finishedAt`.

- [x] **Step 1: Write lifecycle tests**

Cover valid Open→In Progress, completion→Review, stop→Review, approval→Done, Request Changes→In Progress, Monitoring, and rejected transitions including Open→Done and agent-completion→Done.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/domain test`
Expected: FAIL because lifecycle types and transition function are not implemented.

- [x] **Step 3: Implement domain types and transition function**

Implement pure domain logic with explicit errors; do not place persistence or provider calls in the domain package.

- [x] **Step 4: Run domain tests**

Run: `bun run --filter @forgelane/domain test`
Expected: PASS, including all invalid-transition assertions.

### Task 3: PostgreSQL Schema and Repositories

**Files:**
- Create: `packages/database/src/schema/{enums,projects,tasks,executions,sessions,events,approvals,index}.ts`
- Create: `packages/database/package.json`
- Create: `packages/database/src/client.ts`
- Create: `packages/database/src/repositories/{project,task,execution,event,approval}.repository.ts`
- Create: `packages/database/drizzle.config.ts`
- Create: `docker-compose.yml`
- Test: `tests/integration/database/repositories.test.ts (PostgreSQL integration test)`

**Interfaces:**
- `ProjectRepository.create(input): Promise<Project>` and `.getById(id): Promise<Project | null>`.
- `TaskRepository.create(input): Promise<Task>`, `.getById(id): Promise<Task | null>`, `.listByProject(projectId): Promise<Task[]>`, `.save(task): Promise<Task>`.
- `EventRepository.append(event): Promise<{ inserted: boolean; event: StoredEvent }>`, `.listAfter(sessionId, cursor, limit): Promise<StoredEvent[]>`.
- `ApprovalRepository.upsertPending(input): Promise<ApprovalRequest>`, `.resolve(id, resolution): Promise<ApprovalRequest>`.
- All repositories receive a typed Drizzle database handle; IDs are UUIDs and timestamps are UTC.

- [x] **Step 1: Write PostgreSQL repository integration tests**

Use Testcontainers PostgreSQL. Assert project/task persistence, task status persistence, unique provider-event deduplication, ordered cursor replay, and approval resolution persistence.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run test:integration -- tests/integration/database`
Expected: FAIL because schema, migrations, and repositories do not exist.

- [x] **Step 3: Implement schema, migrations, and repositories**

Use foreign keys and unique `(provider, providerEventId)` constraints. Store raw provider payload as JSONB alongside normalized event fields. Use transaction boundaries for approval resolution and event insertion.

- [x] **Step 4: Run database integration tests**

Run: `bun run test:integration -- tests/integration/database`
Expected: PASS against a real PostgreSQL container.

### Task 4: Server API, Authentication Boundary, and SSE Replay

**Files:**
- Create: `apps/server/src/app.ts`, `apps/server/src/main.ts`
- Create: `apps/server/src/modules/projects/{project.routes,project.service}.ts`
- Create: `apps/server/src/modules/tasks/{task.routes,task.service}.ts`
- Create: `apps/server/src/modules/events/event-stream.routes.ts`
- Create: `packages/contracts/src/http/{project,task}.schema.ts`
- Create: `packages/contracts/src/events/event.schema.ts`
- Test: `apps/server/src/modules/{projects,tasks,events}/*.test.ts`

**Interfaces:**
- `buildServer(deps: ServerDependencies): FastifyInstance`.
- `POST /api/projects`, `GET /api/projects`, `GET /api/projects/:projectId`.
- `POST /api/projects/:projectId/tasks`, `GET /api/projects/:projectId/tasks`, `GET /api/tasks/:taskId`.
- `GET /api/sessions/:sessionId/events?after=<eventId>` streams persisted events as SSE and replays events after the cursor before subscribing to new events.
- Validate every request/response with Zod; use a local single-user authentication adapter for MVP and keep identity/authorization checks explicit at route boundaries.

- [x] **Step 1: Write API and SSE contract tests**

Assert project/task create-read persistence, validation errors, project/task relationship checks, SSE replay ordering, and no duplicate delivery when a live event races with replay.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/server test`
Expected: FAIL because routes and event stream do not exist.

- [x] **Step 3: Implement Fastify routes and event stream**

Use injected services/repositories; never import Host workspace or shell modules into Server. SSE cursor is the durable event ID, not an in-memory counter.

- [x] **Step 4: Run Server tests**

Run: `bun run --filter @forgelane/server test`
Expected: PASS.

### Task 5: Web Project, Kanban, and Task Creation

**Files:**
- Create: `apps/web/src/main.tsx`, `apps/web/src/app/router.tsx`, `apps/web/src/app/query-client.ts`
- Create: `apps/web/src/features/projects/{project-list,project-create}.tsx`
- Create: `apps/web/src/features/board/{board-page,task-column,task-card}.tsx`
- Create: `apps/web/src/features/tasks/{task-create-dialog,task-detail-page}.tsx`
- Create: `apps/web/src/lib/api-client.ts`
- Test: `apps/web/src/features/{projects,board,tasks}/*.test.tsx`

**Interfaces:**
- Routes: `/projects`, `/projects/:projectId/board`, `/tasks/:taskId`.
- `apiClient` exposes typed `listProjects`, `createProject`, `listTasks`, `createTask`, and `getTask` methods generated/validated from shared contracts.
- Board columns are `Open`, `In Progress`, `Review`, `Monitoring`, and `Done`; task creation defaults to `Open`.

- [x] **Step 1: Write UI tests**

Assert project creation, task creation dialog, persisted task display after query reload, correct status columns, and absence of a direct Open→In Progress drag transition.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/web test`
Expected: FAIL because the React app and feature components do not exist.

- [x] **Step 3: Implement the responsive Web UI**

Use TanStack Query for server state and keep workflow transitions server-authoritative. Provide loading, empty, and error states; do not use mock data in production routes.

- [x] **Step 4: Run Web tests and production build**

Run: `bun run --filter @forgelane/web test` and `bun run --filter @forgelane/web build`.
Expected: PASS; project and board routes render with persisted API data.

### Task 6: Agent Host Contract and OpenCode Adapter

**Files:**
- Create: `packages/contracts/src/host/{host-command,host-event}.schema.ts`
- Create: `packages/agent-core/package.json`, `packages/opencode-adapter/package.json`
- Create: `packages/agent-core/src/provider.ts`
- Create: `packages/opencode-adapter/src/{client,provider,event-mapper}.ts`
- Create: `apps/host/src/{main,host-server,host-auth}.ts`
- Create: `apps/host/src/runtime/{execution-manager,workspace-registry}.ts`
- Test: `packages/opencode-adapter/src/*.test.ts`
- Test: `apps/host/src/**/*.test.ts`

**Interfaces:**
- `AgentProvider` methods: `health()`, `createSession(input)`, `resumeSession(input)`, `sendMessage(input)`, `stopSession(input)`, `getSessionStatus(input)`, `subscribeEvents(input)`, and capability-gated approval methods.
- `HostCommand` is a discriminated union for `create_execution`, `resume_session`, `send_message`, `stop_session`, and `resolve_approval`.
- Host authenticates Server requests with a per-install secret; compare secrets in constant time and never return the secret to the browser.
- Workspace registry maps an opaque `workspaceId` to an allow-listed canonical directory; callers cannot supply arbitrary absolute paths to execution commands.

- [x] **Step 1: Inspect installed OpenCode SDK/API and write adapter contract tests**

Record the supported OpenCode version and exact SDK/API operations in `docs/architecture/opencode-integration.md`. Tests must cover health, create/resume, send, stop, status, event normalization, unknown event preservation, and unsupported approval capability behavior using a fake OpenCode transport.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/opencode-adapter test` and `bun run --filter @forgelane/host test`.
Expected: FAIL because provider contract and adapter are absent.

- [x] **Step 3: Implement provider contract, adapter, and Host process**

Use the supported OpenCode SDK/API, not Desktop UI automation or internal database access. Preserve provider-native event payloads. Reject unregistered workspace IDs and unsupported commands.

- [x] **Step 4: Run adapter and Host tests**

Run: `bun run --filter @forgelane/opencode-adapter test` and `bun run --filter @forgelane/host test`.
Expected: PASS, including Host authentication and workspace allow-list tests.

### Task 7: Execution Orchestration and Conversation Experience

**Files:**
- Create: `packages/conversation/package.json`
- Create: `packages/conversation/src/{turn,part,group-events}.ts`
- Create: `apps/server/src/modules/executions/{execution.service,execution.routes}.ts`
- Create: `apps/server/src/modules/conversations/{conversation.service,conversation.routes}.ts`
- Create: `apps/web/src/features/conversation/{conversation-page,turn,part-renderer,composer,model-selector}.tsx`
- Create: `apps/web/src/features/executions/{start-execution-button,execution-status}.tsx`
- Test: `packages/conversation/src/group-events.test.ts`
- Test: `apps/server/src/modules/{executions,conversations}/*.test.ts`
- Test: `apps/web/src/features/conversation/*.test.tsx`

**Interfaces:**
- `groupProviderEvents(events: ProviderEvent[]): ConversationTurn[]` groups text/reasoning/tool activity by provider turn identity while retaining raw event references.
- `POST /api/tasks/:taskId/executions` starts an execution and performs the sole Open→In Progress transition.
- `POST /api/sessions/:sessionId/messages`, `POST /api/sessions/:sessionId/stop`, and `GET /api/sessions/:sessionId`.
- Conversation UI renders one assistant turn with nested parts/tool activity; composer supports send, stop, model selection, and follow-up.

- [x] **Step 1: Write event grouping, orchestration, and UI tests**

Assert multiple provider events become one assistant turn, duplicate/out-of-order events are deduplicated, starting twice does not create duplicate active executions, task status changes only after Host confirms execution creation, and terminal execution states clear Working UI.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/conversation test`, `bun run --filter @forgelane/server test`, and `bun run --filter @forgelane/web test`.
Expected: FAIL because conversation grouping and execution flow are absent.

- [x] **Step 3: Implement conversation grouping and execution orchestration**

Persist execution/session linkage before streaming. Forward Host events into the event repository and publish them over SSE only after persistence. On reconnect, replay by durable cursor. The Web UI derives Working from execution/session state, not a client-only timer.

- [x] **Step 4: Run focused and package tests**

Run the three commands from Step 2.
Expected: PASS; a simulated reconnect produces the same ordered conversation without duplicate parts.

### Task 8: Action Required, Approval, and Human Review

**Files:**
- Create: `apps/server/src/modules/approvals/{approval.service,approval.routes}.ts`
- Create: `apps/server/src/modules/reviews/{review.service,review.routes}.ts`
- Create: `apps/web/src/features/action-required/{notification-bell,action-required-popover}.tsx`
- Create: `apps/web/src/features/reviews/{review-panel,review-actions}.tsx`
- Test: `apps/server/src/modules/{approvals,reviews}/*.test.ts`
- Test: `apps/web/src/features/{action-required,reviews}/*.test.tsx`

**Interfaces:**
- `GET /api/action-required` returns pending permission/decision requests with session title, kind, and `createdAt`.
- `POST /api/approvals/:approvalId/resolve` accepts a provider-specific validated resolution and persists the outcome.
- `POST /api/tasks/:taskId/review/approve` and `POST /api/tasks/:taskId/review/request-changes` enforce human-only review transitions.
- Notification bell displays pending count; popover closes on outside click; selecting an item navigates directly to its session.

- [x] **Step 1: Write approval and review tests**

Cover permission allow/deny, decision answer, repeated resolution, stale request after provider disconnect, global inbox count, direct-to-session navigation, agent completion→Review, human approve→Done, and Request Changes→In Progress.

- [x] **Step 2: Run tests and verify expected failure**

Run: `bun run --filter @forgelane/server test` and `bun run --filter @forgelane/web test`.
Expected: FAIL because approval/review routes and UI are absent.

- [x] **Step 3: Implement durable approvals and review controls**

Persist pending request before publishing it. Resolve provider action and database state idempotently; surface provider errors. Do not change task status when an approval is merely pending or resolved. Enforce review transitions in the domain service.

- [x] **Step 4: Run approval/review tests**

Run both commands from Step 2.
Expected: PASS; resolved requests disappear from the actionable inbox and remain auditable.

### Task 9: End-to-End Workflow, Recovery, and Deployment

**Files:**
- Create: `tests/e2e/fixtures/{database,opencode,host}.ts`
- Create: `tests/e2e/workflow/create-start-chat-approve-review.spec.ts`
- Create: `tests/e2e/recovery/reconnect-replay.spec.ts`
- Create: `Dockerfile`, `apps/web/Dockerfile`, `apps/server/Dockerfile`, `apps/host/Dockerfile`
- Modify: `docker-compose.yml`, `.github/workflows/ci.yml`, `README.md`
- Create: `docs/architecture/development-and-deployment.md`

**Interfaces:**
- `docker compose up --build` starts PostgreSQL, Server, Web, and Host with persistent database storage.
- Environment variables are validated at process startup; secrets are not committed and are not exposed to the Web bundle.
- Playwright uses a real PostgreSQL container and a real OpenCode integration environment where available; provider contract tests remain deterministic with a fake transport.

- [x] **Step 1: Write complete Playwright workflow and recovery tests**

Assert create project/task → start execution → send message → observe grouped assistant response/tool event → handle permission/decision → agent completes → Review → human approves → Done. Add reload/reconnect replay and duplicate-event scenarios.

- [x] **Step 2: Run E2E and verify expected failure**

Run: `bun run test:e2e`
Expected: FAIL on missing end-to-end workflow or an unmet acceptance assertion; capture the first concrete failure before implementation.

- [x] **Step 3: Implement deployment, fixtures, and recovery fixes**

Add Docker Compose health checks, persistent PostgreSQL volume, startup validation, Host reconnect/reconciliation, and documented local setup. Fix only behavior demonstrated by failing tests.

- [ ] **Step 4: Run full verification and live deployment acceptance**

Run: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run test:integration`, `bun run test:e2e`, and `docker compose config`.
Static checks, unit tests, PostgreSQL integration tests, Playwright, production Web build, and Compose configuration pass. Docker image tags were produced, but the Compose build command did not return cleanly after image unpack and the Docker/WSL control plane became unresponsive. Full containerized startup is not accepted: the current Windows OpenCode service is loopback-only and is not reachable from the Agent Host container. A live OpenCode structured decision is visible in the Action Required inbox and is intentionally left pending for the product owner to answer. Repeat the final deployment/recovery acceptance after Docker networking is explicitly configured and the pending native decision is resolved by its owner.

---

## Execution Notes

- Execute tasks in order; each task is independently testable and should be reviewed before moving on.
- Prefer small vertical slices over speculative framework scaffolding.
- If the installed OpenCode SDK/API cannot provide a required operation, stop and document the capability gap before inventing a workaround or relying on Desktop UI automation.
- Keep the first release single-user/local-first. Do not add multi-tenant roles, billing, or a second provider in this plan.

## Verification Record — 2026-12-05

- `bun x biome check .`: passed, 127 files.
- `bun run typecheck`: passed.
- `bun run lint`: passed.
- `bun run test`: passed, 26 files / 126 tests.
- `bun run --filter @forgelane/web build`: passed.
- `bun run test:integration`: passed, 4 PostgreSQL integration tests.
- `bun run test:e2e`: passed, 1 Playwright workflow covering create → start → chat → permission resolution → review → done with deterministic provider fixtures.
- `docker compose config --quiet`: passed.
- `git diff --check`: passed (one existing README line-ending warning only).
- Live OpenCode 2.4.5: real sessions were created; a read-only execution completed and its native terminal event moved the task to Review; human review approval moved it to Done. A separate native structured decision form was recovered from OpenCode after its creation event was missed, persisted to PostgreSQL, and rendered in the real Web UI with its provider options. It remains pending because the answer belongs to the product owner.
- Live permission smoke: the harmless shell operation was auto-allowed by the current OpenCode policy, so no native permission request was emitted. Permission allow/deny and provider-native resolution are covered by deterministic adapter/Server tests and the Playwright fixture, but still need a live prompt under an explicitly configured ask policy.
- Live browser smoke: login, Action Required badge, direct session navigation, and structured Option A/Option B rendering passed.
- Post-restart runtime acceptance: Server and Agent Host health endpoints returned `ok`, Web returned HTTP 200, PostgreSQL container was healthy, authenticated project/session/action-required APIs responded, and the task model endpoint returned 30 models.
- Live decision UX refinement: provider choices now render as explicit selectable radio cards; submit stays disabled until a required choice is selected. Playwright verified both choices visible, selection enables submit, and the model selector exposes all 30 available models. The test decision remains unsubmitted for the product owner.
- Conversation rendering refinement: empty assistant event shells are filtered from the visible timeline; composer and conversation now use a stable viewport layout instead of a nested scrolling page.
- Recovery/security: Host event stream reconnects with backoff; pending approvals and missed terminal state are reconciled from provider state; SSE replay redacts workspace paths; ForgeLane DB retains raw provider payloads.
- Container deployment remains unverified. OpenCode listens on Windows loopback, which the Docker Host container cannot reach through the Docker bridge. The build generated `feature-forgelane-mvp-server`, `feature-forgelane-mvp-host`, and `feature-forgelane-mvp-web` images, but the Docker/WSL command later timed out. Do not restart Docker Desktop automatically because other application containers share that engine.




