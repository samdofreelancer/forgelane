# ForgeLane Board Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Harden the existing Trello-inspired board so create/edit persistence, responsive layout, recovery states, and keyboard behavior are verified and reliable without changing ForgeLane lifecycle rules.

**Architecture:** Keep the existing React/TanStack Query/Fastify board architecture. Improve client flows and tests around existing task APIs, without introducing a drag/status-transition subsystem or persisted presentation state. Use the existing fixed lifecycle columns and task-detail workflow as boundaries.

**Tech Stack:** TypeScript, React/Vite, TanStack Query, Fastify, Zod, Vitest, Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-forgelane-board-hardening-design.md`

## Global Constraints

- Retain the five statuses `open`, `in_progress`, `review`, `monitoring`, and `done`; do not add configurable columns.
- Do not add free drag/drop status movement or start an execution as a board side effect.
- Open to In Progress occurs only through the explicit execution flow; Review to Done requires human approval.
- Search, label, due-date, and sort are presentation-only and must not mutate task state.
- Create/edit failures keep dialogs/drawers open and entered values intact unless the API definitively succeeds.
- Ambiguous create transport outcomes do not auto-retry or claim success; show unknown-outcome/manual refresh guidance instead.
- Preserve light/dark themes and existing loading, retry, error, empty, and active-filter states.
- Dialog/drawer/filter controls must have accessible names and keyboard operation.
- Do not create git commits unless the product owner explicitly asks.

## Review Focus

- Ambiguous create response: if send times out or transport result is unknown, no automatic retry or success claim; test in task-create-dialog.test.tsx.
- Create API failure: dialog remains open with retained values and retryable error; test in task-create-dialog.test.tsx.
- Drawer Save failure: unsaved values remain intact and error is reported; test in task-details-drawer.test.tsx.
- Narrow viewport: five columns remain usable and board scrolls horizontally rather than crushing cards; test via layout assertions/E2E viewport smoke.
- Focus/Escape: dialog/drawer close restore focus and trap Tab where modal; test in component or browser tests.

---

## File Structure

- Modify `apps/web/src/features/tasks/task-create-dialog.tsx` and `task-create-dialog.test.tsx` for save/unknown-outcome behavior.
- Modify `apps/web/src/features/tasks/task-details-drawer.tsx` and `task-details-drawer.test.tsx` for save/recovery/focus behavior.
- Modify `apps/web/src/features/board/board-page.tsx` and `board-page.test.tsx` for success/refetch/error integration.
- Modify `apps/web/src/features/board/board-toolbar.tsx` and board utility tests for filter consistency and keyboard/menu behavior.
- Modify `apps/web/src/styles.css` for responsive board/column scrolling.
- Add or extend `tests/e2e/` board journey for create/edit/reload/filter/viewport smoke coverage if the repository E2E harness is available.

## Task 1: Harden Create Task Persistence and Recovery

**Files:**
- Modify: `apps/web/src/features/tasks/task-create-dialog.tsx`
- Test: `apps/web/src/features/tasks/task-create-dialog.test.tsx`
- Consume: `apiClient.createTask(projectId, input)` in `apps/web/src/lib/api-client.ts`

**Interfaces:**
- Keep `TaskCreateDialogProps { projectId: string; onCreated: (task: Task) => void; onClose: () => void }`.
- Preserve create submit payload `{ title: string; description?: string }`.
- Add local UI states for confirmed success and retryable/unknown error; no new public API signatures.

- [x] **Step 1: Add failing tests for confirmed success, API failure, and unknown/timeout outcome**

In `task-create-dialog.test.tsx`, assert:
- 201 create response calls `onCreated` with status `open`, closes through the caller flow, and never claims success before a 201 response.
- a rejected/500 create response keeps dialog open, retains title/description, shows an accessible retryable error, and permits a second submit.
- an ambiguous transport rejection (for example `TypeError('Failed to fetch')`) does not auto-retry and shows unknown-outcome/manual-refresh copy rather than “Task created”.

- [x] **Step 2: Run focused test and verify failure**

Run: `bunx vitest run apps/web/src/features/tasks/task-create-dialog.test.tsx`

Expected: FAIL for missing recovery/unknown-outcome behavior.

- [x] **Step 3: Implement create recovery states in task-create-dialog.tsx**

Disable submit while saving. Add copy for confirmed success, retryable failure, and unknown outcome. For ambiguous transport outcomes, do not auto-retry or call `onCreated`; preserve values and offer the existing close/manual refresh path. Keep the dialog open on retryable and unknown outcomes.

- [x] **Step 4: Run focused test and verify pass**

Run: `bunx vitest run apps/web/src/features/tasks/task-create-dialog.test.tsx`

Expected: PASS.

## Task 2: Harden Card Edit Persistence and Recovery

**Files:**
- Modify: `apps/web/src/features/tasks/task-details-drawer.tsx`
- Test: `apps/web/src/features/tasks/task-details-drawer.test.tsx`
- Consume: `apiClient.updateTask(taskId, input)` and `onSaved(updatedTask)`.

**Interfaces:**
- Keep `TaskDetailsDrawerProps { task: Task; labels: ProjectLabel[]; onClose(): void; onSaved(task: Task): void }`.
- Save payload remains title, description, checklist, dueDate, and labelIds.

- [x] **Step 1: Add failing tests for save failure, retry, Cancel/Escape, and reload-source behavior**

In `task-details-drawer.test.tsx`, assert:
- PATCH failure keeps drawer open, retains unsaved values, reports an accessible error, and permits retry.
- Cancel/Escape closes and does not issue PATCH.
- successful save invokes `onSaved(updatedTask)` and board-facing metadata is sourced from returned task data.
- saving disables Save and exposes a clear saving state.

- [x] **Step 2: Run focused test and verify failure**

Run: `bunx vitest run apps/web/src/features/tasks/task-details-drawer.test.tsx`

Expected: FAIL for missing save-failure/saving assertions.

- [x] **Step 3: Implement drawer save/recovery behavior**

Keep existing payload and `onSaved` contract. Disable save while saving, keep unsaved state on PATCH failure, report failure accessibly, and preserve the existing Cancel/Escape and focus-restoration behavior.

- [x] **Step 4: Run focused test and verify pass**

Run: `bunx vitest run apps/web/src/features/tasks/task-details-drawer.test.tsx`

Expected: PASS.

## Task 3: Integrate Board Success and Reload Behavior

**Files:**
- Modify: `apps/web/src/features/board/board-page.tsx`
- Test: `apps/web/src/features/board/board-page.test.tsx`

**Interfaces:**
- `onCreated(task: Task): Promise<void>` invalidates the project tasks query and closes create.
- `onSaved(task: Task): Promise<void>` updates/invalidate task queries and closes drawer.

- [x] **Step 1: Add failing board tests for create/refetch and edit/refetch behavior**

Assert:
- after create callback, project tasks query invalidation/refetch is requested and success banner remains tied to created task.
- after saved callback, the saved task replaces query data or refetch is requested and the selected drawer closes.
- task API error/retry state remains available and board lifecycle columns stay fixed.

- [x] **Step 2: Run focused test and verify failure**

Run: `bunx vitest run apps/web/src/features/board/board-page.test.tsx`

Expected: FAIL only if integration assertions are not already satisfied.

- [x] **Step 3: Adjust board query integration**

Keep no drag/status transition controls. Ensure create/edit flows always use server-confirmed task data and existing TanStack Query invalidation/refetch patterns.

- [x] **Step 4: Run focused test and verify pass**

Run: `bunx vitest run apps/web/src/features/board/board-page.test.tsx`

Expected: PASS.

## Task 4: Responsive Board and Independent Column Layout

**Files:**
- Modify: `apps/web/src/styles.css`
- Test: `apps/web/src/features/board/board-page.test.tsx` and/or repository Playwright board journey

**Interfaces:**
- No JS API changes.
- Preserve `.kanban-board`, `.kanban-column`, `.task-list`, and existing theme selectors; CSS may add named responsive/scroll classes.

- [x] **Step 1: Add failing layout assertions or E2E smoke**

At representative widths 1440, 1024, and 390:
- assert board is wider than viewport and scrollable at narrow widths or that columns remain at a usable minimum width;
- assert no overlapping column headers/controls in the rendered layout;
- assert board, drawer, and dialogs remain operable.

- [x] **Step 2: Run existing board test/E2E and verify gap**

Run: `bunx vitest run apps/web/src/features/board/board-page.test.tsx`

Expected: layout gap may not be detectable by DOM unit test; add Playwright only if harness supports viewport assertions.

- [x] **Step 3: Implement responsive CSS**

Use the existing media-query structure. At widths where five usable columns cannot fit, set fixed/minimum column widths and horizontal board scroll. At desktop widths, preserve five-column fit. Add constrained column/page vertical overflow and readable header controls. Do not shrink columns below the usable minimum solely to fit.

- [x] **Step 4: Verify**

Run relevant Vitest board tests and, where available:

`bunx playwright test tests/e2e/trello-board.spec.ts --project=chromium`

Expected: PASS or report harness limitation explicitly.

## Task 5: Keyboard and Filter/Sort Interaction Verification

**Files:**
- Modify: `apps/web/src/features/board/board-toolbar.tsx` where accessibility gaps are confirmed
- Modify: `apps/web/src/features/tasks/task-create-dialog.tsx` and `task-details-drawer.tsx` if focus behavior is incomplete
- Test: corresponding component tests plus board E2E journey

**Interfaces:**
- Preserve filter inputs/types and existing `onChange(filters)` contract.
- Preserve existing `aria-label` and role conventions.

- [x] **Step 1: Add failing keyboard/filter assertions**

Assert:
- search and due-date controls are keyboard operable and accessible;
- label details/menu can open/close by keyboard and expose `Manage labels`;
- dialog/drawer Escape and Tab behavior work;
- active filter removal and clear-all update filter state and result count consistently.

- [x] **Step 2: Run focused tests and verify failure**

Run:

`bunx vitest run apps/web/src/features/board/board-page.test.tsx apps/web/src/features/tasks/task-create-dialog.test.tsx apps/web/src/features/tasks/task-details-drawer.test.tsx`

Expected: FAIL for gaps identified.

- [x] **Step 3: Implement minimal accessibility corrections**

Use existing native form controls and details/menu patterns where practical. Add/retain focus trap, initial focus, Escape, focus restoration, accessible names, and active-filter semantics without adding pointer-only dependencies.

- [x] **Step 4: Run focused tests**

Run the command from Step 2.

Expected: PASS.

## Task 6: End-to-End Board Smoke

**Files:**
- Create/modify: `tests/e2e/trello-board.spec.ts` if absent or appropriate

- [x] **Step 1: Add smoke journey for create, edit, reload, filters, and responsive layout**

The journey should:
- open one existing project board;
- create a named test task and confirm it appears in Open;
- open a board task, edit title/metadata, save, reload, and confirm persistence;
- run search/clear and due-date/clear where fixture data supports assertions;
- resize/navigate narrow viewport and confirm horizontal board access;
- not drag cards or assert lifecycle status changes.

- [x] **Step 2: Run E2E**

Run: `bunx playwright test tests/e2e/trello-board.spec.ts --project=chromium`

Expected: PASS, or document a concrete harness/environment blocker rather than a code pass.

- [x] **Step 3: Run focused web suite**

Run:

`bunx vitest run apps/web/src/features/board apps/web/src/features/tasks/task-create-dialog.test.tsx apps/web/src/features/tasks/task-details-drawer.test.tsx`

Expected: PASS.


## Execution notes

- The Playwright config has no named `chromium` project; the board E2E was run successfully with `bunx playwright test tests/e2e/trello-board.spec.ts` (default project).
- The board E2E journey covers create, edit, reload, filters, sorting, filter-menu keyboard close, desktop/tablet/mobile widths, lane vertical scrolling, sidebar collapse/expand, and mobile drawer Escape.
- Create transport failures that are not ApiError are treated as unknown outcomes; the dialog blocks resubmission and instructs the user to close and refresh/check Open. HTTP API errors remain retryable.


- The drawer already retained form values and exposed retryable API errors before this hardening; new tests verify that behavior, and closing controls are disabled while a save is pending.
- Board-level create/save callbacks already used TanStack Query invalidation and server-returned task data; new integration tests verify those existing guarantees rather than duplicating callback implementation.

