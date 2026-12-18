# Action Required Action Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the navigation-only Action Required bell popover with an inline, session-aware action center that resolves permissions and decisions in place.

**Architecture:** Extend pending action data with approval payload, render a shared approval form/card in the existing NotificationBell, and reuse it on session pages where practical. Keep resolution through the existing `/api/approvals/:approvalId/resolve` endpoint and TanStack Query invalidation.

**Tech Stack:** React/Vite, TanStack Query, TypeScript, Fastify/Zod, Vitest, Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-action-required-action-center-design.md`

## Global Constraints

- Inline resolves permissions and decisions but does not include task review Approve/mark Done.
- Session page default scope is This session; other top-bar contexts default All.
- Outside session context, This session is hidden or disabled.
- Approvals are grouped by session; sessions are ordered by newest pending activity.
- Permission bulk Allow once is not included.
- A confirmed API response is required before removing a card or claiming success.
- Ambiguous transport failures do not optimistically remove or claim success.
- Open session is a secondary explicit navigation action.
- Preserve existing session approval UI and resolution payload formats.
- Unresolved decision drafts are discarded when the panel closes/reopens.
- Malformed approval payload renders a safe fallback card, not guessed fields or a crash.

## Review Focus

- Payload omitted or malformed: Action Center should show stable fallback/refresh error, not crash or incorrectly render fields.
- Resolve success followed by stale polls: only remove confirmed resolved IDs and reconcile server pending list.
- Decision required fields: Submit disabled until required fields are valid; test in shared approval component.
- Permission always/reject: payload exactly matches existing resolution union; test API/component.
- Scope off-session: This session absent/disabled and All default.
- Narrow viewport: panel is contained and scrollable.

---

## File Structure

- Modify `apps/server/src/modules/approvals/approval.service.ts` and approval route tests to expose pending payload.
- Modify `apps/web/src/lib/api-client.ts` types for ActionRequired payload.
- Create shared approval rendering/resolution helpers/components under `apps/web/src/features/action-required/` and/or reuse session-page exported helpers.
- Modify `apps/web/src/features/action-required/notification-bell.tsx`, test, and styles.
- Pass optional `currentSessionId` from session page top bar.
- Add/extend E2E or component tests for inline resolution and scope.

## Task 1: Add Pending Payload to Action Required API

**Files:**
- Modify: `apps/server/src/modules/approvals/approval.service.ts`
- Modify or test: `apps/server/src/modules/approvals/approval.routes.ts`, `apps/server/src/modules/approvals/approval.service.test.ts`
- Modify: `apps/web/src/lib/api-client.ts`

**Interfaces:**
- `ActionRequiredItem` adds `payload: unknown`.
- `ApprovalService.listPending()` maps pending approval rows to include `approval.payload`.
- Session and global pending endpoints remain compatible where payload shape is unknown.

- [ ] **Step 1: Add failing service/API tests**

Assert listPending includes `payload` from approval and existing fields; session-less/global clients can receive payload.

- [ ] **Step 2: Run focused tests and verify failure**

Run repository's focused server approval test command.

- [ ] **Step 3: Implement payload mapping and web type**

Include payload in service result and `ActionRequiredItem`, no resolution behavior change.

- [ ] **Step 4: Run focused tests**

Expected: PASS.

## Task 2: Extract or Add Shared Approval Presentation

**Files:**
- Create/modify: `apps/web/src/features/action-required/approval-controls.tsx`
- Modify: `session-page.tsx` only if extracting existing field logic

**Interfaces:**
- A renderer for permission summary/actions and structured decision fields.
- Resolution callbacks receive existing resolution payload shapes.

- [ ] **Step 1: Add component tests for permission and structured decision**

Assert actions emit `{kind:'permission',decision:'once'|'always'|'reject'}` and decision emit `{kind:'decision',answer}`.

- [ ] **Step 2: Run test and verify failure**

Expected: FAIL until shared component exists.

- [ ] **Step 3: Implement minimal shared controls**

Reuse existing payload conventions from session-page; avoid changing resolution API.

- [ ] **Step 4: Run tests**

Expected: PASS.

## Task 3: Convert NotificationBell to Action Center

**Files:**
- Modify: `apps/web/src/features/action-required/notification-bell.tsx`
- Modify: test
- Modify: `apps/web/src/styles.css`

**Interfaces:**
- `NotificationBell({ currentSessionId?: string })`.
- Scope: This session when currentSessionId provided, otherwise All.
- Resolve mutation calls existing `apiClient.resolveApproval`.

- [ ] **Step 1: Add failing tests**

Assert session context defaults This session and All, off-session hides/disables This session, grouping, inline permission resolve, and Open session navigation.

- [ ] **Step 2: Run test and verify failure**

Expected: FAIL.

- [ ] **Step 3: Implement Action Center**

Add scope control, session grouping, inline cards/actions, confirmed-remove/error behavior, and Open session.

- [ ] **Step 4: Run test**

Expected: PASS.

## Task 4: Pass Session Context from Session Page

**Files:**
- Modify: `apps/web/src/features/conversation/session-page.tsx`
- Modify relevant call sites/tests

**Interfaces:**
- Top-bar `NotificationBell currentSessionId={sessionId}`.

- [ ] **Step 1: Add test/compile assertion**

Assert session top bar renders bell with currentSessionId behavior.

- [ ] **Step 2: Update call and run tests**

Pass prop only in session page; other usages remain All.

## Task 5: Responsive and Accessibility Polish

**Files:**
- Modify: styles and notification/action components/tests.

- [ ] **Step 1: Add responsive/a11y assertions or browser smoke**

Assert panel stays in viewport, Escape/outside close, accessible scope/control names, and keyboard operation.

- [ ] **Step 2: Implement minimal CSS/focus behavior**

Desktop popover bounded; narrow bottom sheet/viewport-bounded panel; restore focus where practical.

- [ ] **Step 3: Run focused web tests**

Expected: PASS or documented environment blocker.

## Task 6: End-to-End Action Center Smoke

- [ ] **Step 1: Add E2E journey**

Open session, verify This session default and All scope, resolve permission/decision inline, and verify count/card removal.

- [ ] **Step 2: Run E2E**

Expected: PASS or concrete harness blocker.
