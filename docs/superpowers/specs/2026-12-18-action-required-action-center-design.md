# Action Required Action Center Design

**Status:** Approved in conversation
**Date:** 2026-12-18

## Intent

Make ForgeLane approval handling fast and contextual: users should be able to resolve pending permission and decision requests from the top-bar Action Required control without leaving the current board/task/project/session context unless they explicitly choose to open the session.

## Approaches considered

1. **Inline Action Center popover (selected):** expand the existing bell popover into a compact action center with scope controls, grouped session cards, inline resolve actions, and optional Open session navigation.
2. **Right-side Action Drawer:** gives complex decisions more room, but blocks more of the page and reads more like a new workspace than a quick action.
3. **Session-only inline approvals:** reuses the session page UI, but requires navigation on board/global pages and does not solve the reported friction.

Option 1 is selected because it is fast for permission decisions and sufficient for normal decision payloads while retaining an escape hatch to the full session.

## Goals

- Resolve permission and decision approvals directly from the top-bar Action Required control.
- Preserve context: resolving on the board remains on the board.
- Support `This session` and `All` scopes.
- On session pages, default to `This session`; allow switching to `All`.
- Outside session context, hide or disable `This session`.
- Group approvals by session, newest session/activity first.
- Keep `Open session` as a secondary navigation action.
- Reuse ForgeLane's existing approval resolution API and session approval payload format.
- Keep task review `Approve & mark Done` in task workflow; do not present it as an Action Required approval.
- Provide loading, empty, error, pending-save, success-removal, and retry states.

## Non-goals

- Replacing the session page approval UI.
- Bulk `Allow always` or `Reject`.
- Moving task human-review approval into Action Required.
- Configurable notification grouping or persistent panel layout.
- Offline approval or optimistic resolution before server confirmation.

## Anti-goals

- Do not navigate away merely to decide a permission or answer a structured decision.
- Do not claim success before the resolve API confirms.
- Do not discard a decision card because of a UI-only filter or local network retry uncertainty.
- Do not bulk resolve destructive or `always` permissions without a separate explicit UX not included in this phase.

## Current constraints

- `NotificationBell` is shared across top bars and only shows rows linking to `/sessions/:sessionId`.
- `/api/action-required` supplies pending items but does not currently include approval payload.
- `/api/sessions/:sessionId/approvals` supplies approval payload.
- `/api/approvals/:approvalId/resolve` resolves permission or decision payloads.
- Session page already has permission and structured decision rendering; this design should reuse or extract that rendering rather than fork incompatible behavior.

## Scope and context behavior

- `NotificationBell` accepts an optional `currentSessionId`.
- If `currentSessionId` is present:
  - default scope is `This session`;
  - panel offers `This session` and `All`;
  - switching scope filters the same pending data.
- If `currentSessionId` is absent:
  - `This session` is hidden or disabled;
  - default scope is `All`.
- If the current session has no pending approvals, show “No pending actions for this session” and offer/allow switching to All.
- Scope is session-local panel state and does not persist.

## Panel behavior

- Desktop: expanded popover, approximately 440–520px wide, viewport-bounded height, internal scroll.
- Narrow viewport: use a bottom sheet or viewport-bounded panel rather than overflowing horizontally.
- Header: title, pending count, close.
- Scope segmented control: `This session` / `All` when session context exists.
- Items are grouped by session:
  - session title;
  - pending count;
  - approvals sorted by newest within session.
- Sessions sorted by newest pending approval/activity.
- Each approval card shows kind, title, waiting age, and relevant payload summary.
- `Open session` is a secondary text/link action.

### Permission approval

- Primary actions:
  - `Allow once`;
  - `Allow always`;
  - `Reject`.
- Each action resolves the existing approval with the matching permission resolution payload.
- Bulk `Allow once` may be offered for all permission approvals in one session only if the existing resolver semantics are confirmed; no bulk in initial implementation. Keeping bulk out of scope for this design avoids accidental cross-request approval.
- On confirmed success, remove only that approval and refresh action-required/active session queries.
- On failure, keep card and show retryable error.

### Decision approval

- Render the existing structured decision fields from approval payload:
  - boolean;
  - text/number/integer;
  - select/options;
  - multiselect;
  - custom answer where supported.
- Submit sends the existing `{ kind: 'decision', answer }` resolution.
- Disable Submit while saving or while required fields are missing.
- On confirmed success, remove only that approval and refresh.
- On failure, keep entered values and show retryable error.

## Data/API

- Prefer enriching `/api/action-required` with `payload` for pending approvals so the global panel can render decisions without one request per session.
- Alternatively, the panel may fetch `/api/sessions/:sessionId/approvals` per displayed session. The selected approach must avoid excessive fan-out and stale payload mismatches.
- The API contract should retain `id`, `sessionId`, `sessionTitle`, `kind`, `title`, `payload`, `createdAt`.
- Session approval endpoint remains the source for session page and should remain compatible.
- Resolution remains `POST /api/approvals/:approvalId/resolve`.
- Payload exposure follows the existing authorization boundary of session/action-required APIs; if workspace/user scoping changes later, payload must be filtered at the same boundary.
- Approval payload is runtime-validated for rendering. Malformed payload remains visible as a safe fallback card with Open session and refresh/retry, not guessed fields or a crash.

## State and consistency

- Pending count is server-backed and refreshes/polls as before.
- Panel mutation success uses confirmed API response, then invalidates `action-required` and relevant session approvals.
- Ambiguous transport errors do not optimistically remove cards or claim success.
- Panel closing/reopening should not lose unresolved entered values unless a confirmed resolution or explicit close policy discards it.
- Concurrent/session invalidation should remove approvals that are no longer pending.
- Unresolved decision values are discarded when the panel closes/reopens; confirmed resolution or explicit close never claims success.

## Accessibility

- Bell has accessible name and expanded state.
- Panel is labeled dialog/popover and dismissible by close/Escape/outside click.
- Scope controls are keyboard operable.
- Session groups and cards have readable headings.
- Permission actions have accessible names; decision fields follow existing labels.
- Focus is managed for opening/closing and unresolved decision fields.
- Status/error/result changes are announced; resolution success should not be noisy.

## Acceptance criteria

- From a page outside session context, open All and resolve a permission/decision inline.
- From a session page, default to This session and allow All.
- Outside session context, This session is hidden or disabled.
- Resolve once/always/reject permission and confirmed success removes only the resolved item.
- Submit structured decision in popover, confirmed success removes item and refreshes count.
- Failed resolution keeps the card/input and allows retry.
- Open session remains available and navigates explicitly.
- Session grouping and newest-session ordering are correct.
- Narrow viewport panel stays within viewport and scrolls.
- Task review approval remains outside this Action Center.
- Component/E2E tests cover scope, grouping, permission, decision, failure, and navigation.

## Builder decisions

- Enrich global action-required payload vs session fan-out: choose based on payload volume and existing API conventions; payload is needed for inline decisions and should avoid N+1.
- Exact popover width and narrow breakpoint.
- Whether unresolved entered decision values survive panel close/reopen: initial call discards on close/reopen; preserve only within the open panel unless a future design explicitly adds draft persistence.
- Shared approval field/component extraction from session-page vs a second compatible renderer.

## Out of scope

- Task review approval.
- Bulk permission resolution.
- Persistent notification scope.
- Approval audit/undo.
