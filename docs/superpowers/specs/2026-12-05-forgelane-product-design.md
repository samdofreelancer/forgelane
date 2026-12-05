# ForgeLane Product Design

**Status:** Approved by product owner — 2026-12-05  
**Date:** 2026-12-05

## Approaches considered

1. **Modular Monolith + separate Agent Host (selected):** one product Server owns domain and persistence; a separately running Host owns workspace and provider operations. This gives a clear security and deployment boundary without distributed-system overhead, and allows the Host to move to another machine later.
2. **All-in-one Server:** the API process also accesses workspaces and runs provider operations. This is simpler initially but couples the web-facing server to the source-code machine and makes remote/multiple Hosts harder to introduce safely.
3. **Microservices:** independently deploy API, runtime, event, and provider services. This adds operational and debugging cost before independent scaling is needed.

The user selected approach 1. It best fits local-first execution today and remote Host/provider expansion later. Approach 2 weakens the required workspace security boundary; approach 3 is premature for the MVP.

## Intent

ForgeLane is an AI Coding Task & Execution Platform. It gives a developer one place to manage coding work, assign tasks to AI coding agents, follow their conversations and tool activity, handle approvals, and review the resulting work.

The first release integrates OpenCode. The product must remain provider-ready so Codex, Claude Code, or other agents can be added later without making provider-specific session concepts the core product domain. The Web App is the primary product and must work independently of the existing OpenCode Desktop plugin.

## Goals

- Manage projects and coding tasks through a Kanban workflow.
- Start and control OpenCode executions from the Web App.
- Provide an OpenCode-quality conversation experience: streaming, grouped assistant turns, tool calls/results, terminal output, file changes, model selection, stop, retry, follow-up, and session resume.
- Centralize permission and decision requests in an Action Required inbox.
- Persist task, execution, conversation, approval, review, and event state in ForgeLane's own database.
- Support reconnect and event replay without periodic full-page/session polling.
- Run the initial Server and Host on one machine while preserving a process boundary for a future remote Host.

## Non-goals for the first release

- Codex, Claude Code, or multi-provider execution.
- Multi-tenant SaaS, organization billing, or public user management.
- Distributed microservices, Kubernetes, Kafka, or a bespoke AI/agent engine.
- Reimplementing OpenCode's agent runtime or its internal persistence layer.
- Requiring the OpenCode Desktop plugin for Web App functionality.

## Anti-goals

- Do not mark a task Done merely because an agent session stopped or completed.
- Do not render each provider event as an independent assistant message.
- Do not make the OpenCode internal database the product source of truth.
- Do not expose arbitrary filesystem or shell access directly through the public-facing Server.
- Do not introduce provider abstractions that erase useful provider-native capabilities or force false equivalence between providers.

## Product workflow

The primary workflow is:

`Create Project → Create Task → Start Execution → Converse with Agent → Agent Completes → Review → Done`

Task lifecycle:

- `Open → In Progress` only when a user starts an execution.
- Agent completion or session stop requests `Review`; it does not mark the task `Done`.
- `Review → Done` requires human approval.
- `Review → In Progress` through Request Changes; continue the existing session when the provider supports it, otherwise create a new execution under the same task.
- `Monitoring` represents an external wait such as PR review, CI/CD, deployment, or another human/team action.

Action Required is a global inbox, not a Kanban status. A task may remain `In Progress` while an OpenCode permission or decision request is pending. Inbox items identify the session, request kind (`permission` or `decision`), and waiting duration; selecting one opens the relevant session directly. Do not add a redundant `Human request` category.

## Domain model

The product-owned hierarchy is:

`Project → Task → Execution → Agent Session → Conversation`

- **Project** groups work and workspace configuration.
- **Task** is the durable business identity and owns the workflow status.
- **Execution** is one attempt to complete a task. A task can have multiple executions, including retries or provider handoffs.
- **Agent Session** is a provider-specific session attached to an execution.
- **Conversation** contains normalized turns/parts while retaining original provider event payloads and metadata.

Provider-specific concepts must stay behind adapters. Do not assume all providers share identical session, turn, tool-call, or approval semantics.

## Conversation and event semantics

- A single assistant turn can contain multiple text, reasoning, tool-call, tool-result, and file-change events. The UI groups these according to provider turn semantics instead of rendering every event as a separate assistant message.
- Persist normalized conversation records and raw provider events in ForgeLane storage.
- Use REST for commands/queries and SSE for live event delivery in the initial release. Support durable event IDs, reconnect, replay, and deduplication.
- A completed/failed/stopped provider operation must reliably leave the UI's working state and update execution/task workflow appropriately.
- Permission and decision requests are durable, actionable records. Approval results and errors must be reflected in the session and inbox; stale requests must not remain actionable after resolution or provider disconnection.

## Architecture

Use a **Modular Monolith plus a separate Agent Host Runtime**.

1. **Web Client** — React SPA for projects, Kanban, task details, conversation, Action Required, review, and settings.
2. **Server** — Node.js/Fastify application exposing REST commands/queries and SSE events. It owns domain rules, authorization boundaries, orchestration, and persistence.
3. **Agent Host** — separate TypeScript process on the machine containing the source workspace. It manages workspace access, Git/worktrees, OpenCode connectivity, session lifecycle, and provider event forwarding. The Server must not directly execute arbitrary shell commands or access arbitrary user files.
4. **Provider Adapter** — OpenCode adapter first. A narrow provider contract covers connection/health, session creation/resume, message submission, stop, status, event subscription, and approval operations where supported. Preserve provider-native payloads when normalization would lose information.
5. **Database** — PostgreSQL owned by ForgeLane. OpenCode's internal database is not the product database and must not be used as the source of truth for ForgeLane tasks or conversations.

Initial deployment may place Web, Server, Host, OpenCode, and PostgreSQL on one PC. Keep Server↔Host communication behind an explicit contract so Host can move to another machine later.

## Technology baseline

- TypeScript throughout; Node.js LTS for production runtime.
- Web: React + Vite, Tailwind CSS, shadcn/ui, TanStack Router, TanStack Query, Zustand, React Hook Form, Zod.
- Conversation rendering: React Markdown and Shiki, with structured renderers for tool activity, terminal output, and diffs.
- Server: Fastify, Zod, OpenAPI.
- Persistence: PostgreSQL + Drizzle ORM.
- Realtime: REST + SSE with durable event replay; add WebSocket only if a demonstrated requirement needs it.
- Host: TypeScript process using the supported OpenCode SDK/API rather than scraping the Desktop UI.
- Tests: Vitest for unit/integration, Playwright for browser E2E, Testcontainers for PostgreSQL-backed tests.
- Tooling: Bun for package management/workspaces/development where compatible; Node.js LTS in production.
- Deployment: Docker Compose, persistent volumes, HTTPS, and Tailscale-friendly remote access.

## Proposed monorepo boundaries

```text
apps/
  web/                 # React SPA
  server/              # Fastify API and domain orchestration
  host/                # Workspace and provider runtime
packages/
  domain/              # Project, Task, Execution and lifecycle rules
  contracts/           # API and event schemas
  conversation/        # Normalized turns and parts
  agent-core/          # Provider interfaces
  opencode-adapter/    # OpenCode-specific integration
  database/            # Drizzle schema and migrations
  ui/                  # Shared UI components
  config/              # Shared TypeScript and tooling config
tests/
  integration/
  e2e/
docs/
  architecture/
  adr/
  superpowers/
```

Keep boundaries pragmatic: introduce packages when they enforce a real dependency boundary, not merely to maximize package count.

## Initial delivery sequence

1. Repository foundation: workspace, strict TypeScript, lint/format, test runners, CI-ready scripts, and architecture decision records.
2. Product foundation: PostgreSQL schema/migrations, Project and Task domain/API, and Kanban UI with persisted state.
3. Runtime foundation: Host↔Server contract, OpenCode health/connectivity, workspace binding, and execution/session lifecycle.
4. Conversation: durable turns/events, SSE streaming/replay, grouped assistant responses, tool activity, model selection, stop and follow-up.
5. Approval and review: permission/decision inbox, approve/deny/answer flows, review/request-changes, and lifecycle transitions.
6. End-to-end hardening: create→start→chat→approval→complete→review→done; reconnect, duplicate events, provider interruption, and recovery.

## Acceptance criteria for the first usable release

- A user can create a project and task, and the task persists after reload.
- Starting a task creates an execution and OpenCode session; only this action moves the task from Open to In Progress.
- The user can converse with the agent in the Web App and see one coherent assistant turn even when it contains multiple provider events and tool calls.
- Conversation and execution state survive browser reload and reconnect; events are replayed without duplicate messages.
- Permission and decision requests are visible in a global inbox and can be resolved from the Web App; resolving them updates the session without incorrectly changing task status.
- Agent completion/stop requests Review, not Done. Human approval moves Review to Done; Request Changes returns the task to In Progress.
- The complete primary workflow is covered by Playwright E2E against a real PostgreSQL instance and an OpenCode integration test environment.
- The Web App remains usable without OpenCode Desktop or the legacy desktop plugin.

## Builder decisions left open

- Exact Server↔Host transport and authentication mechanism, selected to fit local-first deployment and remote-host security.
- Exact OpenCode SDK/API methods and event mapping, verified against the installed/supported OpenCode version during implementation.
- Detailed database indexes, retention policy, and event compaction strategy, driven by query and recovery requirements.
- Visual design tokens and responsive breakpoints, while prioritizing desktop task execution and usable mobile monitoring/approval.

## Review note

The independent builder-check worker could not start because its chat failed to report back. The primary builder therefore performed the required review manually against lifecycle semantics, Server/Host boundary, provider abstraction, event persistence/replay, security, and MVP acceptance. No unresolved product-owner decision was found; implementation-specific choices remain explicitly delegated to the builder above.
