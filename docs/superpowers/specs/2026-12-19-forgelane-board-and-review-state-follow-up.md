# ForgeLane Board Overflow and Review State Follow-up

**Status:** Ready for implementation
**Date:** 2026-12-19

## Intent

Close two concrete UX gaps found while exploring the running ForgeLane app:

1. Make horizontal board overflow discoverable at every viewport where it occurs.
2. Keep the task/agent workspace's loading, execution, and review-ready states consistent.

This is a focused follow-up to the approved [Board Hardening Design](./2026-12-18-forgelane-board-hardening-design.md) and [App UI/UX Hardening Design](./2026-12-18-forgelane-app-ui-ux-hardening.md). Preserve their lifecycle, accessibility, and persistence requirements.

## Browser evidence

- At a 1280px viewport with the sidebar expanded, the board content was horizontally scrollable and the Done lane was partly clipped, but the text scroll hint was hidden.
- At 900px and 390px, the hint was visible and the board could be scrolled horizontally.
- On a Review task, the task header showed “Completed · Ready for review”. During initial session loading, the conversation showed “Loading active session…” while a response also displayed “Working”. The session content appeared after a delay.
- The existing Action Required design intentionally excludes task review approval. A Review task with no pending permission or decision approvals may therefore have an Action Required count of zero; do not change this behavior as part of this follow-up.

## Scope 1: Board overflow affordance

### Requirements

- Determine whether the board overflows using the rendered board's actual scrollable dimensions, not only a viewport-width breakpoint.
- When horizontal overflow exists, show the existing “Scroll horizontally to see all five lanes” hint (or equivalent) at desktop, tablet, and narrow widths.
- When all lanes fit, hide the hint.
- Keep horizontal scrolling available and preserve usable lane widths. Do not introduce page-level horizontal overflow or shrink lanes to force a fit.
- Re-evaluate the affordance when the viewport, sidebar layout, or board dimensions change. Keep the existing edge fade in sync with whether more lanes are available to the right.
- Keep the hint readable in both themes and do not let it overlap the board toolbar or lane content.

### Acceptance criteria

- At 1280px with the sidebar expanded, when the board overflows, the hint is visible and scrolling can reveal the complete Done lane.
- At 900px and 390px, the hint remains visible when the board overflows and horizontal scrolling works.
- At a sufficiently wide viewport where all five lanes fit, the hint and right-edge fade are absent.
- Resizing across those cases updates the hint and edge fade without requiring a page reload.
- The document itself does not gain horizontal overflow as a side effect.

## Scope 2: Task and agent state consistency

### Requirements

- Treat task lifecycle state, active-session loading state, and assistant-turn streaming state as distinct signals.
- While the active session is loading, show the existing loading state in the conversation region. Do not present loading alone as evidence that the agent is working.
- A task shown as “Completed · Ready for review” must not simultaneously present a completed assistant response as “Working”.
- If the agent is genuinely still producing a response, show a consistent running state and keep review actions unavailable until the response is complete.
- When the session loads successfully, render its actual conversation and state without a stale loading or working indicator.
- On session-load failure, show the existing error and Retry action; do not leave a blank pane or imply active execution.
- Preserve the existing task lifecycle and approval boundary. Do not move task review actions into Action Required or change Action Required counts.

### Acceptance criteria

- With a Review task whose execution is complete but session request is delayed, the task header remains “Completed · Ready for review”, the conversation announces that the session is loading, and no response is falsely marked “Working”.
- Once the completed session loads, its response is readable, no stale loading/working label remains, and review actions are available.
- If the session is genuinely streaming, the UI communicates that state consistently and keeps approval actions disabled until streaming finishes.
- If loading fails, Retry is available and the UI does not claim the agent is running or the response is ready.
- Existing Open/In Progress/Review/Done lifecycle behavior remains unchanged.

## Non-goals

- Changing task statuses, execution transitions, or review/approval ownership.
- Adding lane drag-and-drop, persisted ordering, new board settings, or new API fields.
- Including task reviews in Action Required.
- Redesigning the task workspace or changing the existing session-loading error/retry flow.

## Verification

- Add focused component tests for board overflow-affordance visibility and task/session status combinations.
- Add or extend a browser test at representative wide, intermediate, and narrow viewport sizes.
- Verify the completed-review session-loading case and the genuinely-streaming case, including that review actions are disabled only while work is actually active.
- Run the smallest relevant test selectors and the existing web type-check/build used by the repository.
