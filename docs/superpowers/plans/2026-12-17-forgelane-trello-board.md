# Trello-Inspired ForgeLane Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make ForgeLane's project board easier to scan and manage with Trello-inspired cards, persisted labels and due dates, filters, and task details while preserving the existing execution lifecycle.

**Architecture:** Keep the five lifecycle columns and task workflow in the existing React/Fastify modular monolith. Persist project-scoped labels and task-label associations in PostgreSQL, store due dates as date-only values, and expose them through existing task APIs plus project-label endpoints. Keep card filtering and presentation in the web client; route execution, conversation, review, and approval through the existing task-detail workflow.

**Tech Stack:** TypeScript, React/Vite, TanStack Query, Fastify, Zod, PostgreSQL, Drizzle ORM, Vitest, Testcontainers, Playwright, Bun.

**Spec:** `docs/superpowers/specs/2026-12-17-forgelane-trello-inspired-board-design.md`

## Global Constraints

- Retain the five task statuses: `open`, `in_progress`, `review`, `monitoring`, and `done`; do not add configurable columns.
- Open → In Progress occurs only when a user explicitly starts an execution.
- Agent completion or stop requests Review, not Done; Review → Done requires human approval; Request Changes returns the task to In Progress.
- Do not add free drag/drop status movement or start an OpenCode session as a side effect of a board interaction.
- Labels are project-scoped. Deleting a label requires confirmation and removes only its task associations.
- Label matching supports Any/All; search, label, and due-date filters combine with AND semantics.
- “Due soon” means today through the next seven calendar days, inclusive, using the user's local calendar date; store due dates as date-only values.
- Lane counts show currently visible cards; the board result count shows the filtered total.
- The task details drawer edits title, description, checklist items, labels, and due date; execution and review actions remain on task detail.
- Respect ForgeLane's existing light/dark theme; keep horizontal board scrolling usable on narrow viewports and preserve keyboard access for cards, filters, menus, and the drawer.
- Do not add comments, member assignment, attachments, custom fields, templates, power-ups, automation rules, or reports in this phase.
- Follow the existing project rule: do not create git commits unless the product owner explicitly asks for commits.

## Review Focus

- An invalid date string or impossible calendar date must be rejected; `null` must clear a due date. Test in the task API contract/update tests.
- Unknown or cross-project label IDs must be rejected without changing task content or associations. Test in the server task PATCH tests.
- Deleting one label must not delete its tasks or their other labels. Test in the PostgreSQL repository integration tests.
- Local-date boundaries (yesterday, today, seven days ahead, eight days ahead) and Any/All + AND filter composition must be deterministic. Test in board utility tests.
- A metadata edit must refresh the board without losing the selected task or bypassing the explicit Start session / review flow. Test in drawer tests and the board E2E journey.

---

## File Structure

- Create `packages/domain/src/project/project-label.ts` for the shared `ProjectLabel` type; extend `packages/domain/src/task/task.ts` with `labels` and `dueDate`.
- Create `packages/contracts/src/http/project-label.schema.ts`; extend `packages/contracts/src/http/task.schema.ts` for response and update payloads.
- Create `packages/database/src/schema/project-labels.ts` and `task-labels.ts`; add `due_date` to `tasks`; export the schemas through the existing barrels. Generate the migration under `packages/database/drizzle/`.
- Create `packages/database/src/repositories/project-label.repository.ts`; extend `TaskRepository` to load and update task metadata transactionally.
- Create `apps/server/src/modules/labels/project-label.routes.ts`; register it through `app.ts`, `dependencies.ts`, and `main.ts`.
- Extend `apps/web/src/lib/api-client.ts` with project-label operations and the task metadata update shape.
- Create `apps/web/src/features/board/board-task-utils.ts` for due-date classification, filtering, and sorting; create its focused unit tests.
- Create `board-task-card.tsx` and `board-toolbar.tsx` for card and board controls; update `board-page.tsx` to compose them and derive visible lane counts.
- Create `apps/web/src/features/tasks/task-details-drawer.tsx` and `project-label-manager.tsx` for metadata editing and label CRUD.
- Add board/drawer styles to the existing `apps/web/src/styles.css`.
- Extend `apps/server/src/app.test.ts` and `tests/integration/database/repositories.test.ts`; add focused web tests and `tests/e2e/trello-board.spec.ts`.
- Update `README.md` with the board's user-facing capabilities.

### Task 1: Persist Project Labels and Task Due Dates

**Files:**
- Create: `packages/domain/src/project/project-label.ts`
- Modify: `packages/domain/src/index.ts`, `packages/domain/src/task/task.ts`
- Create: `packages/contracts/src/http/project-label.schema.ts`
- Modify: `packages/contracts/src/http/task.schema.ts`, `packages/contracts/src/index.ts`
- Create: `packages/database/src/schema/project-labels.ts`, `packages/database/src/schema/task-labels.ts`
- Modify: `packages/database/src/schema/tasks.ts`, `packages/database/src/schema/index.ts`
- Create: `packages/database/src/repositories/project-label.repository.ts`
- Modify: `packages/database/src/repositories/task.repository.ts`, `packages/database/src/repositories/index.ts`, `packages/database/src/index.ts`
- Create: generated migration in `packages/database/drizzle/`
- Test: `tests/integration/database/repositories.test.ts`
- Update fixtures: `packages/domain/src/task/task-transition.test.ts`, `apps/server/src/modules/reviews/review.service.test.ts`, `apps/server/src/modules/executions/execution.service.test.ts`, `apps/web/src/features/board/board-page.test.tsx`, `apps/web/src/features/tasks/task-detail-page.test.tsx`, `apps/web/src/features/tasks/task-create-dialog.test.tsx`, `tests/e2e/task-execution-journey.spec.ts`

**Interfaces:**
- Produces `ProjectLabel = { id: string; projectId: string; name: string; color: string }`.
- `Task` includes `labels: ProjectLabel[]` and `dueDate: string | null`; API dates use `YYYY-MM-DD`.
- `ProjectLabelRepository.listByProject(projectId): Promise<ProjectLabel[]>`, `.create(input: { projectId: string; name: string; color: string }): Promise<ProjectLabel>`, `.update(projectId: string, labelId: string, input: { name?: string; color?: string }): Promise<ProjectLabel | null>`, and `.delete(projectId: string, labelId: string): Promise<boolean>`.
- `TaskRepository.updateContent(taskId, input)` accepts `UpdateTaskContentInput = { title?: string; description?: string | null; checklist?: TaskChecklistItem[]; dueDate?: string | null; labelIds?: string[] }`; it returns the updated task or `null` when the task does not exist.
- `TaskLabelScopeError` identifies unknown or cross-project label IDs; `ProjectLabelConflictError` identifies a duplicate project label name. Routes translate these specific errors to HTTP 400 and 409 respectively.
- Label rows are project-scoped; task-label associations use a join table with foreign keys that cascade when a label is deleted. Task metadata updates and association replacement are one transaction.

- [ ] **Step 1: Write failing PostgreSQL repository tests**

Add tests that create a project label, assign it to a task, persist a due date, reload both, clear the due date, and delete a label without deleting the task or other label associations. Add a lifecycle-save assertion proving a status update preserves due date and labels.

- [ ] **Step 2: Run the focused integration test and verify it fails**

Run: `bun run test:integration:vitest -- tests/integration/database/repositories.test.ts`
Expected: FAIL because label repositories, task metadata fields, and schema tables are not implemented.

- [ ] **Step 3: Implement typed metadata persistence**

Add a PostgreSQL `date` column for `due_date`, `project_labels` and `task_labels` tables, project-scoped label uniqueness, and cascade deletion of label associations. Extend `Task` and the task schemas; default legacy responses to `labels: []` and `dueDate: null`. Implement batch label loading for `getById` and `listByProject`; replace label associations transactionally only when `labelIds` is supplied. Preserve associations in lifecycle `save`.

Generate and inspect the migration with `bun run --filter @forgelane/database db:generate`.

- [ ] **Step 4: Run repository tests and typecheck**

Run: `bun run test:integration:vitest -- tests/integration/database/repositories.test.ts`
Expected: PASS, including label scoping, label deletion, and lifecycle metadata preservation.
Run: `bun run typecheck`
Expected: PASS with all task fixtures updated to the new response shape.

### Task 2: Expose Label and Task Metadata APIs

**Files:**
- Create: `apps/server/src/modules/labels/project-label.routes.ts`
- Modify: `apps/server/src/app.ts`, `apps/server/src/dependencies.ts`, `apps/server/src/main.ts`
- Modify: `apps/server/src/modules/tasks/task.routes.ts`
- Modify: `apps/server/src/app.test.ts`
- Modify: `apps/web/src/lib/api-client.ts`

**Interfaces:**
- `GET /api/projects/:projectId/labels` returns `ProjectLabel[]`.
- `POST /api/projects/:projectId/labels` accepts `{ name, color }` and returns `201` with the created label.
- `PATCH /api/projects/:projectId/labels/:labelId` accepts a non-empty subset of `{ name, color }`.
- `DELETE /api/projects/:projectId/labels/:labelId` returns `204`; unknown project/label returns `404`, duplicate project label name returns `409`.
- `PATCH /api/tasks/:taskId` accepts optional `dueDate: string | null` and `labelIds: string[]` alongside the existing content fields. Reject malformed dates, unknown labels, and labels from another project with `400`; do not mutate the task on validation failure.
- `apiClient` exposes `listProjectLabels`, `createProjectLabel`, `updateProjectLabel`, `deleteProjectLabel`, and `updateTask` with the corresponding typed payloads.

- [ ] **Step 1: Write failing Fastify route tests**

In `app.test.ts`, cover label list/create/update/delete, missing project and label errors, duplicate names, valid task metadata PATCH, clearing a due date with `null`, invalid/impossible dates, and cross-project/unknown label IDs with no repository mutation.

- [ ] **Step 2: Run the focused server test and verify it fails**

Run: `bun run test -- apps/server/src/app.test.ts`
Expected: FAIL because label routes, dependencies, and metadata payloads are not registered.

- [ ] **Step 3: Implement route contracts and API client methods**

Use strict Zod schemas: trimmed label names up to 40 characters, six-digit hex label colors, date-only due dates, and UUID label IDs. Add `ProjectLabelRepository` to `ServerDependencies`, instantiate it in `main.ts`, register the route in `buildServer`, and translate repository validation errors into explicit `400` responses. Keep task status out of the PATCH schema.

- [ ] **Step 4: Run server tests and typecheck**

Run: `bun run test -- apps/server/src/app.test.ts`
Expected: PASS, including validation failures that do not call the update operation.
Run: `bun run typecheck`
Expected: PASS.

### Task 3: Build Board Cards, Filters, and Sorting

**Files:**
- Create: `apps/web/src/features/board/board-task-utils.ts`
- Create: `apps/web/src/features/board/board-task-utils.test.ts`
- Create: `apps/web/src/features/board/board-task-card.tsx`
- Create: `apps/web/src/features/board/board-toolbar.tsx`
- Modify: `apps/web/src/features/board/board-page.tsx`, `apps/web/src/features/board/board-page.test.tsx`
- Modify: `apps/web/src/styles.css`

**Interfaces:**
- `BoardFilters = { search: string; labelIds: string[]; labelMatch: 'any' | 'all'; dueDate: 'all' | 'overdue' | 'soon' | 'none' }`.
- `getDueDateState(dueDate: string | null, today: string): 'none' | 'overdue' | 'soon' | 'upcoming'`.
- `filterBoardTasks(tasks: Task[], filters: BoardFilters, today: string): Task[]`.
- `sortBoardTasks(tasks: Task[], sort: 'default' | 'title' | 'due-date' | 'updated'): Task[]`; due-date sorting places tasks without a due date last.
- `BoardTaskCard({ task, today, onOpen }: { task: Task; today: string; onOpen: (taskId: string) => void })` displays task title, description preview, short ID, checklist progress, label chips, due-date state, and lifecycle/session context without fetching a separate session per card.

- [ ] **Step 1: Write failing utility and board rendering tests**

Test overdue/today/seven-day/eight-day/no-date classification; Any versus All label matching; AND composition with title/description search and date filter; lane counts and board result count; no-match versus empty-column states; and card metadata rendering.

- [ ] **Step 2: Run the focused web tests and verify they fail**

Run: `bun run test -- apps/web/src/features/board/board-task-utils.test.ts apps/web/src/features/board/board-page.test.tsx`
Expected: FAIL because the utilities, toolbar, and metadata card rendering are not implemented.

- [ ] **Step 3: Implement pure date, filter, and sort helpers**

Keep filters and sorting client-side over the already-loaded project task list. Derive `today` as a local `YYYY-MM-DD` value and compare date-only strings/calendar dates; do not convert task due dates through UTC timestamps. Combine search, selected labels, and due-date filters with AND; use Any/All only within selected labels. Verify the helper tests pass before adding UI state.

- [ ] **Step 4: Implement cards, toolbar, counts, and responsive styles**

Compose `BoardPage` from `BoardToolbar` and `BoardTaskCard`; add search, label Any/All, due-date filters, clear-all, active filter chips, result count, and per-column sorting by default order/title/due date/last updated. Make counts reflect visible cards, distinguish an empty lane from no filter matches, preserve horizontal scrolling and keyboard focus, and use existing light/dark theme tokens.

- [ ] **Step 5: Run focused board tests**

Run: `bun run test -- apps/web/src/features/board/board-task-utils.test.ts apps/web/src/features/board/board-page.test.tsx`
Expected: PASS; existing loading, error, retry, Open task creation, and no-start-session-on-board assertions remain intact.

### Task 4: Add Task Details Drawer and Label Manager

**Files:**
- Create: `apps/web/src/features/tasks/task-details-drawer.tsx`
- Create: `apps/web/src/features/tasks/task-details-drawer.test.tsx`
- Create: `apps/web/src/features/board/project-label-manager.tsx`
- Create: `apps/web/src/features/board/project-label-manager.test.tsx`
- Modify: `apps/web/src/features/board/board-page.tsx`, `apps/web/src/features/board/board-page.test.tsx`
- Modify: `apps/web/src/lib/api-client.ts`, `apps/web/src/styles.css`

**Interfaces:**
- `TaskDetailsDrawer({ task, labels, onClose, onSaved }: { task: Task; labels: ProjectLabel[]; onClose: () => void; onSaved: (updatedTask: Task) => void })` edits title, description, checklist items, `labelIds`, and `dueDate`; it uses `apiClient.updateTask`.
- `ProjectLabelManager({ projectId, labels, onChanged, onClose }: { projectId: string; labels: ProjectLabel[]; onChanged: () => void; onClose: () => void })` lists and creates, renames, recolors, or deletes project labels using the project-label API methods.
- `BoardPage` owns selected-task state and invalidates `['tasks', projectId]` and `['task', taskId]` after a successful save.

- [ ] **Step 1: Write failing drawer and label-manager tests**

Test keyboard and pointer card activation open the drawer; title/description/checklist/label/due-date edits submit the expected PATCH; a successful save refreshes the selected task and board; label CRUD refreshes labels; delete requires confirmation; closing works by close button and Escape; and the full task link remains available.

- [ ] **Step 2: Run focused web tests and verify they fail**

Run: `bun run test -- apps/web/src/features/tasks/task-details-drawer.test.tsx apps/web/src/features/board/project-label-manager.test.tsx`
Expected: FAIL because the drawer and label manager are not implemented.

- [ ] **Step 3: Implement the drawer and metadata editing**

Use accessible dialog/drawer semantics and existing project styles. Keep the board visible behind the drawer. Provide explicit save/error states; do not silently discard failed updates. Include a link to `/tasks/:taskId` for Start session, conversation, review, and approval.

- [ ] **Step 4: Implement project label management**

Support create, rename, color update, and confirmed deletion. After deleting a label, refresh the project labels and task list; the API removes associations while preserving tasks and unrelated labels.

- [ ] **Step 5: Run focused component tests**

Run: `bun run test -- apps/web/src/features/tasks/task-details-drawer.test.tsx apps/web/src/features/board/project-label-manager.test.tsx apps/web/src/features/board/board-page.test.tsx`
Expected: PASS, including selected-task stability and explicit error rendering.

### Task 5: Verify the Board Journey and Update Documentation

**Files:**
- Create: `tests/e2e/trello-board.spec.ts`
- Modify: `README.md`
- Test: `tests/e2e/task-execution-journey.spec.ts` if shared task fixtures require metadata defaults.

**Interfaces:**
- The E2E API fixture returns `labels: []` and `dueDate: null` for tasks without metadata and implements project-label CRUD plus task metadata PATCH.
- The README board description covers cards, labels, due dates, checklist progress, filters, and the existing explicit execution/review workflow.

- [ ] **Step 1: Write a failing Playwright board journey**

Use the existing deterministic API-fixture pattern. Verify a user can open a card drawer, create and assign a label, set a due date, filter by label/date/search, see filtered counts, reload and retain metadata, then open task detail. Assert a narrow viewport can scroll the board without shrinking cards. Assert no session starts until the user explicitly selects a model and clicks Start session; assert Review/Done still use the existing workflow.

- [ ] **Step 2: Run the E2E test and verify it fails**

Run: `bun run test:e2e -- tests/e2e/trello-board.spec.ts`
Expected: FAIL because the board metadata and drawer flow are not implemented.

- [ ] **Step 3: Update the README**

Document the new board capabilities and state clearly that task execution starts explicitly from task detail and human approval is still required to complete a task.

- [ ] **Step 4: Run focused and full validation**

Run:
- `bun run test -- apps/web/src/features/board apps/web/src/features/tasks/task-details-drawer.test.tsx apps/web/src/features/board/project-label-manager.test.tsx apps/server/src/app.test.ts`
- `bun run test:integration:vitest -- tests/integration/database/repositories.test.ts`
- `bun run test:e2e -- tests/e2e/trello-board.spec.ts tests/e2e/task-execution-journey.spec.ts`
- `bun run typecheck`
- `bun run lint`

Expected: all selected tests, typecheck, and lint pass; no execution/review regression appears in the E2E workflow.
