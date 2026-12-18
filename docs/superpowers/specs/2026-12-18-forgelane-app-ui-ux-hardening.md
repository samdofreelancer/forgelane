# ForgeLane App UI/UX Hardening Design

**Status:** Approved
**Date:** 2026-12-18

## Intent

Improve the overall ForgeLane web app through targeted UI/UX hardening while preserving existing routing, architecture, and visual language. The first goal is to make core states (loading, empty, error, running, stopped, permission required) explicit and reliable; the second is to improve discoverability and usability across projects, board, task/agent workspace, conversation, Action Required, and settings.

## Why this change

Computer-use audits found an app that is broadly coherent and visually clean, but with several user-facing gaps:

- Task/agent workspaces can be ambiguous when session data is loading or absent.
- Action Required has live pending behavior that needs broader verification and strong empty/error states.
- The projects route needs better handling of large or duplicate-looking datasets.
- Board horizontal scrolling is usable but needs stronger affordance and responsive behavior.
- Conversation/tool/checklist content can become dense and composer/scroll behavior needs confirmation.
- Sidebar collapsed/expanded and mobile navigation states need consistent labels, tooltips, and recovery behavior.

These changes should make ForgeLane feel trustworthy and usable in real workflows, not simply increase visual density.

## Approaches considered

1. **In-place hardening and targeted UX improvements (selected):** Keep existing routing and architecture. Improve existing components, shared states, responsive CSS, and tests. This is the lowest-risk path and can ship in phases.
2. **Route-first redesign:** Redesign the shell and key routes before wiring existing behavior. This may improve consistency but risks broad layout/regression scope.
3. **Shared design-system pass:** Standardize tokens/components first, then migrate routes. This is valuable long term but slows visible workflow fixes and creates broad refactor risk.

Option 1 is selected. State correctness and user-facing recovery come before visual polish; repeated patterns should be extracted only where they reduce real duplication.

## Resolved product decisions

- MVP scope covers all listed areas, delivered in the four implementation phases in this spec.
- Terminal stopped/error states may expose Retry or Start again according to task status and existing lifecycle rules. The UI must not bypass transitions or present unavailable actions.
- Project duplicate records remain separate and identifiable; the MVP provides search/sort/count and does not silently deduplicate or delete. Dev/test cleanup is separate repository/data operations work.
- Action Required visual/live acceptance requires a live approval fixture/provider in browser. Mocked component/E2E tests supplement but do not replace live visual validation.

## Goals

- Make task/agent/session states explicit and understandable.
- Make project, board, task, conversation, Action Required, and settings loading/error/empty states consistent.
- Preserve one top-bar Action Required control and prevent duplicate/competing controls in sidebar or session UI.
- Keep Action Required resolution contextual: bell opens Action Center; inline resolve stays on the current page; Open session is explicit.
- Improve projects discoverability for large datasets.
- Improve board responsive scrolling and lane/header clarity.
- Improve conversation/composer readability and recovery.
- Preserve task pane/agent pane/mobile navigation preferences.
- Improve keyboard/focus, accessible names, and narrow viewport behavior.
- Preserve existing lifecycle rules and provider boundaries.

## Non-goals

- Recreate a general-purpose project-management suite.
- Change ForgeLane lifecycle statuses or task review/approval ownership.
- Add drag/drop status changes or start execution as a side effect.
- Replace OpenCode/provider/session architecture.
- Implement broad visual rebranding or a complete design system rewrite.
- Delete or reset project/task data automatically.
- Add features that require new backend/domain concepts unless the spec explicitly identifies a missing API.

## Anti-goals

- Do not show duplicate clickable bells or duplicate Action Required navigation.
- Do not navigate to a session merely because the top bell is opened.
- Do not use optimistic success for Action Required or task writes before confirmed API responses.
- Do not hide loading/error states behind a blank pane.
- Do not shrink board columns below usable width only to fit all lanes.
- Do not silently interpret duplicate project names as the same project.
- Do not move human task review approval into Action Required.
- Do not make keyboard users depend on hover or pointer-only affordances.

## Cross-app UX principles

- State before decoration: loading, empty, error, and unavailable states must be legible.
- Keep primary actions close to the object they affect.
- Preserve context by default; navigation is explicit.
- Long-running operations show pending text and disable conflicting actions.
- Failures retain user input and provide Retry where the operation can safely retry.
- Counts, statuses, and empty states describe the same underlying server data.
- Responsive behavior uses scroll or reflow rather than unusable compression.
- Reuse existing app shell/topbar/sidebar and visual language.

## Scope 1: Shared shell and navigation

### Top bar

- Keep one fixed/sticky top bar per route with one Action Required control.
- Preserve brand and route context.
- Mobile top bar must not overlap the bell, brand, settings, or task tabs.
- Action Required popover/panel is not a route navigation trigger.

### Sidebar

- Sidebar contains navigation: project board, recent tasks, All projects, Settings.
- Action Required is not a second sidebar bell or duplicate navigation section.
- Recent task items ellipsize long titles and expose full title/status via accessible title/text.
- Sidebar states:
  - loading;
  - no tasks;
  - could not load with retry;
  - collapsed icon-only with tooltips/accessibility.
- Sidebar collapse/expand state remains persisted.

### Mobile navigation

- Sidebar opens/closes through a clear workspace navigation control.
- Backdrop/Escape/outside close behavior is consistent.
- Focus and scroll behavior should not be trapped unexpectedly.

## Scope 2: Task and agent workspace

### Task pane

- Task title/status/assigned agent hierarchy remains clear.
- Description/edit, checklist/add, and metadata hidden/show are keyboard operable.
- Saving and failed saves provide explicit pending/error states.
- Do not clear unsaved input on a failed save.
- Task pane collapse/expand and mobile task/agent selection preserve preferences.

### Agent pane/session states

The agent pane must distinguish:

- **No active session:** clear empty state, relevant Start session CTA for Open tasks.
- **Loading active session:** loading state, not a false running state.
- **Starting:** explicit progress/copy.
- **Running:** running label, Stop control, conversation/composer.
- **Stopped/completed/error:** appropriate terminal state and next action. Retry or Start again may be offered only when allowed by task status/lifecycle; Review/Done terminal states must not expose an execution CTA that bypasses workflow.
- **Session load failure:** error + Retry; do not claim running.
- **Review:** conversation/review controls remain available according to existing lifecycle.

The agent pane must not appear blank or misleadingly idle if session data is loading or unavailable.

### Pane layout

- Desktop split pane remains independent and resizable behavior stays predictable.
- Task pane and agent pane collapse controls must not overlap.
- Mobile switches between Task details and AI Agent through explicit tabs.
- Sticky or fixed controls must not cover conversation/composer content.

## Scope 3: Conversation and composer

- Preserve existing Markdown, GFM tables/checklists, tool-call summaries, and response metadata.
- Conversation has clear visual grouping for user, assistant, tool/system, and approvals.
- Tool calls remain compact/collapsible; expanded tool detail should be bounded/scrollable.
- Composer is always reachable and not obscured by sticky review/tool controls.
- Enter sends when intended; Shift+Enter inserts newline.
- Model selector, Stop, send, and pending states remain clear.
- Quick prompts are optional and must not crowd narrow layouts.
- Conversation scroll:
  - preserve position on non-new-message updates;
  - provide jump-to-bottom for older scroll position;
  - scroll appropriately on new agent/user output.
- Long tables should scroll within a bounded container rather than expanding the page.
- Code blocks should scroll/wrap according to existing conventions and remain readable.

## Scope 4: Action Required

- Top bell is the sole Action Required popover trigger in normal app chrome.
- No top-bell click navigates automatically.
- Session page may default scope to This session and may switch to All.
- Other routes default All; This session is hidden/disabled where session context is absent.
- Approvals are grouped by session; latest session/activity sorts first.
- Permission and decision approvals resolve inline.
- Open session is explicit secondary navigation.
- Malformed payload is safe fallback + refresh/open session.
- Confirmed resolve success removes only resolved item and refreshes pending count.
- Failures keep card/input and allow retry.
- Ambiguous transport outcomes do not claim success or optimistically remove cards.
- Desktop popover is bounded and scrolls; narrow viewport uses contained bottom sheet/panel.
- Compact permission actions remain content-sized and readable.

## Scope 5: Projects

- Projects page should handle real and long lists.
- Include project count and, based on available data/API:
  - search;
  - sort name/recent/created;
  - pagination or progressive/lazy rendering if dataset size warrants.
- Duplicate names must remain distinguishable and must not be silently deduplicated or deleted.
- Investigate repeated/seed/test-looking projects without deleting user data.
- Keep loading, error, retry, empty, create, and create-error states.
- Project cards should have consistent name/workspace/status hierarchy.
- Optional metadata (task count/recent activity) may be shown only if reliable and included in existing/API data.

## Scope 6: Board

- Keep fixed lifecycle columns and existing task workflow.
- Five-column board remains usable rather than crushed.
- At widths that cannot fit usable lanes, board scrolls horizontally.
- Scroll affordance should say “Scroll horizontally to see all lanes” or equivalent rather than “Swipe” on desktop.
- Lane headers, counts, sort controls, and task cards do not overlap.
- Task lanes have controlled vertical scrolling.
- Sidebar collapse/expand and board scroll state remain usable.
- Filtering/sorting are presentation-only and do not mutate task/status.
- Loading, retry, error, no tasks, no matching tasks, and active-filter states remain clear.

## Scope 7: Settings

- Settings remains a preferences page, not a generic dashboard.
- Theme selection persists and updates app consistently.
- Back behavior is reliable and does not lead to an unexpected blank/history.
- Light/dark controls remain accessible and visibly selected.
- Future settings can use the same section/card pattern without crowding.

## State and API consistency

- Counts and lists are derived from server-confirmed data.
- TanStack Query invalidation/refetch must remain consistent after create/update/resolve.
- No new optimistic success in a write flow unless server confirmation semantics are explicit.
- Ambiguous create/update/resolve transport outcomes must not claim success or auto-retry dangerously.
- Existing APIs should be reused; new API fields require a contract reason and tests.
- Project duplicate cleanup is operational/repository investigation, not automatic destructive client behavior.

## Accessibility

- All icon-only controls have accessible names and tooltips where useful.
- Dialog/popover/drawer focus behavior:
  - labeled;
  - initial focus appropriate;
  - Tab contained;
  - Escape closes when safe;
  - focus restored.
- Status/result changes are announced without excessive live-region noise.
- Color is not the only status indicator.
- Controls have visible hover/focus/pressed/disabled states.
- Narrow layouts remain operable without horizontal page overflow except intentional board scrolling.

## Acceptance criteria

### Shared shell

- Exactly one top-bar Action Required control per route; no duplicate sidebar bell/action section.
- Top bar remains fixed/sticky and narrow layouts do not overlap.
- Sidebar and mobile navigation states pass baseline keyboard/focus tests.

### Task/agent

- Loading, no-session, running, stopped/error, session-load failure, and review states are visibly distinguishable.
- No blank misleading agent pane.
- Task pane/agent pane collapse and mobile tabs preserve preferences and remain usable.
- Task writes retain input on failure and confirmed success refreshes.

### Conversation

- Composer remains reachable and sticky/bounded as designed.
- Long tool/tables/checklists remain contained and readable.
- New output/scroll/back-to-bottom behavior passes representative journeys.
- Enter/Shift+Enter and send/pending/disabled behavior are correct.

### Action Required

- Pending live permission/decision can be resolved inline and count/cards reconcile.
- Open session is explicit.
- Failure/ambiguous transport behavior does not claim success.
- Desktop/narrow layouts remain contained and usable.

### Projects

- Long dataset can be searched/sorted; count is accurate.
- Duplicate names remain separate and identifiable.
- Loading/error/empty/create states are clear.
- No automatic deletion/reset.

### Board

- All lanes remain usable with horizontal scroll at constrained widths.
- Scroll affordance is clear on desktop and mobile.
- Headers/card metadata do not overlap.
- Fixed lifecycle and task workflow remain unchanged.

### Settings

- Theme switch applies/persists across reload and app routes.
- Back and mobile settings controls work.

### Verification

- Component tests cover shared states and controls.
- E2E covers critical desktop/narrow journeys:
  - projects;
  - board;
  - task/agent states;
  - conversation;
  - Action Required live pending;
  - settings theme.
- Full relevant Vitest/build and focused Playwright pass, or environment blockers are stated precisely.
- Browser/live evidence is required for visual approval; mocked/component tests alone are insufficient. Action Required live acceptance uses a live approval fixture/provider, not mocked data alone.

## Implementation phases

1. **State correctness:** task/agent/session states, shell/sidebar, project/board recovery.
2. **High-frequency workflows:** Action Required live, conversation/composer, task pane.
3. **Responsive/polish:** board scroll, project list usability, typography/density, settings/narrow layouts.
4. **Verification:** component/E2E/live browser evidence and regressions.

Exact task breakdown and file-level sequence are out of scope for this spec and should be handled by implementation planning after approval.

## Open builder decisions

- Minimum usable board/project card widths and exact responsive breakpoints.
- Project pagination threshold and whether sort/search can remain client-side for initial scale.
- Whether project task-count/recent-activity metadata is available from existing API or requires contract work.
- Exact conversation jump-to-bottom and scroll-preservation implementation.
- Shared state-component extraction vs route-local variants.

## Out of scope

- Backend schema redesign unless a documented API gap blocks stated behavior.
- Project destructive cleanup.
- Full design-system migration.
- Drag/drop status changes.
- New collaboration/comments/attachments/custom fields.
