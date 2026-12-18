# Trello-Inspired ForgeLane Board Design

**Status:** Approved by product owner  
**Date:** 2026-12-17

## Intent

Make ForgeLane's project board easier to scan and manage, borrowing Trello's compact cards, quick filters, and direct card controls. The board remains a task-management surface for AI coding work; OpenCode execution and conversation stay connected to each task without turning the board into a live chat dashboard.

## Approaches considered

1. **UI polish using existing task data:** Improve card hierarchy, board spacing, search, and a task-detail drawer using title, description, status, and checklist. This is the smallest change, but does not deliver the metadata and filtering users associate with Trello.
2. **Trello essentials (selected):** Use a Trello-first board layout with compact, information-rich cards; persist labels and optional due dates; show checklist progress; add card details, search/filter, and board/list/card menus. Keep ForgeLane's five lifecycle columns and route execution/review actions through the existing task workflow. This balances everyday board utility with lifecycle safety.
3. **Broad Trello parity:** Add configurable lists, free-form drag/drop, templates, comments, attachments, custom fields, automation, and reports. This is a much larger product and data-model expansion, and risks conflicting with ForgeLane's execution lifecycle.

The user selected the Trello-first visual direction and the Trello essentials scope. Option 2 is selected because it adds useful board interactions without replacing ForgeLane's task/execution model.

## Goals

- Make board columns and cards scannable, compact, and comfortable to use, following the selected Trello-first visual direction and respecting ForgeLane's existing light/dark theme.
- Show useful task context on cards: status, labels, due-date state, and checklist completion.
- Let users search and filter tasks without leaving the board.
- Provide quick access to card details and existing task workflows.
- Preserve the current explicit Start session, human review, and approval behavior.
- Keep board interactions responsive and keyboard accessible.

## Non-goals

- Recreate every Trello feature or add a general-purpose project-management product.
- Add configurable columns or change the five lifecycle statuses.
- Add task comments, member assignment, attachments, custom fields, templates, power-ups, automation rules, or reporting in this phase.
- Embed a live OpenCode conversation stream in the board.
- Make task completion equivalent to agent completion.

## Anti-goals

- Do not start an OpenCode execution as a side effect of dragging or otherwise moving a card.
- Do not allow arbitrary status updates that bypass domain lifecycle validation.
- Do not mark a task Done when the agent stops or completes; human approval remains required.
- Do not introduce Trello-only state that is not persisted by ForgeLane.

## Product behavior

### Board and columns

- Retain the five existing columns: Open, In Progress, Review, Monitoring, and Done.
- Keep project name, task creation, task counts, and the workspace navigation already present.
- Add a compact board toolbar for search and filters, with active filter chips and a clear-all action.
- Keep the board horizontally scrollable when the viewport cannot fit all columns; do not shrink cards below a usable width.
- Support creating tasks from the board toolbar and the Open column. New tasks remain Open; other columns do not create tasks directly.
- Add a column menu for supported presentation actions such as sorting. Do not offer archive/delete until ForgeLane has an explicit task-retention model.

### Cards and task details

- Cards show title, optional description preview, short task ID, checklist completion, labels, and due-date state when available.
- An in-progress task with an active execution may show a small execution/session status indicator and a link to open the task; it does not show the live conversation.
- Selecting a card opens a task-details drawer that preserves board context. The drawer shows and edits task metadata and links to the existing task detail page for Start session, conversation, review, and approval actions.
- The drawer edits title, description, checklist items, labels, and due date. It does not duplicate execution, conversation, review, or approval controls.
- Card-level menus expose only supported task actions and metadata editing; destructive archive/delete actions are out of scope.

### Persisted metadata

- Reuse the existing checklist field and display completed/total items on cards.
- Add optional, project-scoped labels that can be attached to a task. Labels have a readable name and color; filtering supports selecting one or more labels.
- Add an optional due date. Cards distinguish overdue, due soon, and future dates; tasks without a due date remain valid.
- Persist labels and due dates through the ForgeLane API and database so they survive reloads. Existing tasks receive empty-label and no-due-date defaults.
- Provide a project label manager to create, rename, recolor, and delete labels. Deleting a label requires confirmation and removes only that label's task associations.
- Preserve existing validation and explicit error reporting for failed saves.

### Search and filters

- Search is scoped to the current project and matches task title and description.
- Filters include labels and due-date windows (overdue, due soon, no due date). Column/status remains visually represented by the fixed board lanes.
- Multiple selected labels support Any/All matching. Search, label matching, and due-date filters combine with AND semantics.
- "Due soon" means today through the next seven calendar days, inclusive, using the user's local calendar date; the API stores a date-only value.
- Lane counts show the number of currently visible cards; a board-level result count shows the filtered total.
- Filtering updates the visible cards and counts without changing persisted task state.
- Provide an empty state that distinguishes no matching tasks from a genuinely empty column.

### Workflow and OpenCode

- The board remains a view of the existing task lifecycle, not an alternate workflow engine.
- Opening an Open task continues to the existing task detail flow, where a user chooses a model and explicitly starts the session.
- Review approval and Request Changes remain explicit actions on the task detail page.
- No free drag/drop status movement is included in this phase. Domain transitions such as starting execution, returning to Review, entering Monitoring, and approving Review must continue through validated workflow commands.
- Board card indicators and cached task data refresh after execution or review events using the existing query invalidation patterns.

## Constraints and existing behavior

- The current task schema persists title, description, checklist, lifecycle status, current execution ID, and timestamps; it has no label or due-date fields.
- The task update API currently accepts title, description, and checklist only. Persisted labels and due dates therefore require contract, API, database migration, and validation updates.
- The domain owns lifecycle transitions. Open → In Progress is caused by starting execution; Review → Done requires human approval; Request Changes starts a follow-up execution. Generic client-side status mutation is not allowed.
- The board currently has five fixed columns, title/description/short-ID cards, project-wide task counts, and task links. Only Open has an Add task control.
- The task detail page owns model selection, Start session, OpenCode conversation, review, and approval. The board must preserve that workflow.
- The existing product design in `2026-12-05-forgelane-product-design.md` remains authoritative for execution, review, and provider boundaries.

## Acceptance criteria

- Board cards display existing fields and the new metadata without losing or obscuring long titles/descriptions.
- Checklist progress, labels, and due-date states are readable at normal and narrow viewport widths.
- Label and due-date changes persist across reloads and are returned by task APIs.
- Search and filters combine predictably, can be cleared, and do not mutate task status or metadata.
- A card drawer can be opened and closed accessibly and provides a clear path to the existing task-detail workflow.
- Start session remains explicit and still requires the existing model selection and workspace validation.
- Agent completion, stop, Request Changes, Monitoring, and approval continue to follow domain transition rules.
- Existing board loading, retry, task creation, and error states continue to work.
- Tests cover metadata validation/persistence, filter behavior, card rendering, drawer interactions, and preservation of execution/review flows.

## Builder decisions left open

- Choose the minimal database representation for project-scoped labels and task-label associations, consistent with existing Drizzle conventions.
- Choose accessible keyboard interactions for menus, filters, and the drawer using existing UI patterns.
- Determine whether board filtering should be client-side over the already-loaded project task list or use an API query, based on the expected project size and current pagination support.

## Builder-check review

The independent review identified ambiguities around label management, filter combination, due-date boundaries, visible counts, and drawer edit scope. These are resolved above as design calls: labels are project-scoped and managed in a label manager; label matching offers Any/All while filter categories combine with AND; due dates use local calendar dates with a seven-day due-soon window; counts reflect visible results; and the drawer edits the task's existing content plus labels and due date. No additional product-owner decision is required before planning.
