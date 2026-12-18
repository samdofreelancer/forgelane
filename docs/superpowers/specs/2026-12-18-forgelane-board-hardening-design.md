# ForgeLane Board Hardening Design

**Status:** Approved
**Date:** 2026-12-18

## Intent

Harden the existing Trello-inspired ForgeLane project board so core interactions are reliable, persisted, accessible, and usable across viewport widths. Preserve ForgeLane's five lifecycle statuses and existing execution/review/approval boundaries.

## Why this change

Computer-use testing confirmed that the board renders, search/filter/sort controls respond, card details open, and create dialogs open. It also identified unverified areas: create/edit persistence end-to-end, card reorder/movement, narrow viewport behavior, and keyboard/accessibility behavior. The improvement should turn those partially verified flows into deterministic acceptance criteria rather than broaden the product-management feature set.

## Approaches considered

1. **Board hardening only (selected):** verify and improve create/edit/save persistence, responsive layout, independent lane scrolling, keyboard/focus behavior, and recovery states. Keep the fixed lifecycle model and explicit task workflow; do not use drag/drop to change status.
2. **Board hardening plus same-lane reorder:** add presentation ordering inside a status. This requires a persisted order field and more board-state/API work but does not materially improve lifecycle safety.
3. **Board hardening plus cross-column drag/status transitions:** allow cards to move columns. It conflicts with the approved lifecycle model: Open to In Progress requires an explicit execution start, Review to Done requires human approval, and several transitions are driven by agent/review events.

Option 1 is selected. Options 2 and 3 would add interaction and persistence complexity without solving the confirmed gaps and would risk bypassing existing workflow rules.

## Goals

- Make Create task actually persist, close predictably, refresh the board, and leave a visible success/error state.
- Make card detail Save persist title, description, checklist, due date, and labels, and reflect them after reload.
- Preserve Cancel and close behavior without accidental writes.
- Make the five-column board usable at desktop, tablet, and narrow widths:
  - desktop can fit or comfortably scroll the board;
  - tablet/narrow viewports use horizontal board scrolling instead of crushing columns;
  - column headers remain readable and controls do not overlap.
- Give each column independent vertical scrolling within the board viewport where practical.
- Preserve keyboard and assistive-technology access for cards, dialogs, drawers, filters, menus, and sort controls.
- Preserve existing loading, retry, error, empty, and active-filter states.
- Keep the fixed statuses `open`, `in_progress`, `review`, `monitoring`, and `done`.
- Keep drag/drop out of status-transition behavior. A future drag/reorder feature requires a separate design.

## Non-goals

- Free cross-column drag/drop status changes.
- Starting an execution or moving to In Progress as a side effect of a board interaction.
- Moving Review to Done outside human approval.
- Configurable columns, swimlanes, comments, attachments, assignments, templates, automation, or reports.
- A full board offline mode or optimistic server-authoritative conflict-resolution system.
- Changing the existing task-detail page or OpenCode execution/review implementation.

## Anti-goals

- Do not represent card movement to another status as persisted unless the domain lifecycle command permits it.
- Do not close a create/edit UI after a failed save.
- Do not silently swallow API failures or claim success when persistence is unknown.
- Do not make keyboard users dependent on pointer-only drag affordances.
- Do not alter board task state when search/filter/sort is used.
- Do not shrink five columns below a usable card width solely to avoid horizontal scrolling.

## Current constraints

- The board is implemented in `apps/web/src/features/board/board-page.tsx` and uses TanStack Query.
- Search, label, due-date, and sort presentation are implemented client-side over the loaded project task list.
- Create and update flows already call the task API and have success/error states.
- The details drawer has focus management and Escape handling.
- The approved Trello board spec requires fixed lifecycle columns and explicitly excludes free drag/drop status movement.
- Task lifecycle transitions remain owned by the domain/server and existing task detail workflow.

## Product behavior

### Create task

- New task entry points (toolbar and Open column) open the same create dialog.
- Title is required; description is optional.
- Submit sends the existing create-task API request.
- While saving, submit is disabled and a clear saving state is shown.
- On success: close the dialog, invalidate/refetch board task data, show the existing success banner, and ensure the task appears in Open.
- On failure: keep the dialog open, retain entered values, focus or announce the error, and allow retry.
- If the request reaches an ambiguous network/outcome state (for example, timeout after send with no confirmed response), do not automatically retry or claim success. Show an unknown-outcome state and provide an explicit board refresh/manual check rather than risking duplicate create requests.
- Cancel/Escape/close never creates or updates a task.

### Edit card details

- Opening a card opens the existing details drawer and preserves board context.
- Save sends all edited metadata in one task update.
- While saving, save is disabled and a clear saving state is shown.
- On success: close or update drawer predictably, update/ invalidate board task data, and reflect saved values after reload.
- On failure: keep the drawer open, retain unsaved values, announce/report the error, and allow retry.
- Cancel/Escape/close discards unsaved drawer edits.

### Filters and sorting

- Search, labels, due date, and sort remain presentation-only and must not mutate task status or metadata.
- Visible lane counts and board result count remain consistent with active filters.
- Clear-all and individual active-filter removal return to the prior unfiltered state.
- Empty states distinguish no tasks in a lane, no tasks matching filters, and failed data loading.

### Layout and scrolling

- At normal desktop widths, preserve a stable five-column board and readable card width.
- At widths that cannot fit usable columns, the board becomes horizontally scrollable rather than shrinking columns below their usable minimum.
- Sidebar collapse/expand must not corrupt board geometry.
- A column can scroll vertically independently of the page when the viewport/board height is constrained.
- Long titles and descriptions remain contained and readable; metadata may wrap or truncate deliberately.
- Header, toolbar, cards, drawer, and dialogs respect existing light/dark themes.

### Keyboard and accessibility

- Cards, add-task actions, filters, sort controls, dialog/drawer close actions are keyboard operable.
- Dialog/drawer use appropriate modal semantics, focus initial control, trap Tab navigation, support Escape, and restore focus on close.
- Filter popovers/menus support a usable keyboard open/close path.
- Status/result changes are announced without noisy live-region updates.
- No interaction depends on drag affordances.

## Persistence and state

- Persist create and edit operations through existing server APIs.
- Board presentation is refreshed from server state using TanStack Query invalidation/refetch.
- The client must not claim persistence success until the API response is confirmed.
- Reload is the final source-of-truth check.
- Add no new persisted board presentation state unless needed for a future explicit feature.

## Acceptance criteria

- Create task via toolbar and Open-column entry points:
  - success creates an Open task, appears after refetch/reload, and shows success feedback;
  - failure keeps input and reports retryable error.
- Edit card via drawer:
  - saving title, description, checklist, due date, and labels persists and survives reload;
  - Cancel/Escape discards unsaved changes;
  - failure keeps the drawer open and data intact.
- Search, label, due-date, clear, and sort interactions produce consistent counts/card sets and do not mutate tasks.
- Board remains usable at representative desktop, tablet, and narrow widths:
  - no unusable crushed columns;
  - expected horizontal/vertical scrolling;
  - no control overlap or inaccessible overflow.
- Dialog/drawer/menu keyboard flows pass baseline Tab, Escape, focus restoration, and accessible-name checks.
- Existing loading, retry, error, empty, and active-filter states remain available.
- Lifecycle behavior is unchanged: no drag/status side effects; Start session/review/approval remain on existing task workflow.
- Automated tests cover create success/failure, edit save/cancel/failure, reload persistence, filters/sorts, responsive structure where practical, and keyboard/focus behavior.

## Builder decisions left to implementation

- Exact board height/column scroll strategy responsive to viewport and app shell.
- Whether to use CSS-only scroll behavior or a small shared hook for viewport constraints.
- Exact focus target and live-region copy within existing UI patterns.
- Test split between component tests and Playwright E2E smoke journeys.
- Ambiguous create/update transport outcomes: do not auto-retry; expose a refresh/manual-check or server-confirmation flow instead of claiming success or risking duplicate writes.

## Out of scope for this design

- Cross-column drag and persisted card ordering.
- API contract changes unless a hardening test exposes an existing defect.
