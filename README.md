# ForgeLane

**Build with agents. Stay in control.**

ForgeLane is an AI coding task and execution platform. It manages task lifecycle, execution sessions, provider-native approvals, and human review. OpenCode is the first execution provider; provider adapters keep the architecture open for future agents.

## Project board

The project board keeps the five ForgeLane lifecycle lanes (Open, In Progress, Review, Monitoring, and Done) and adds compact Trello-inspired cards with project labels, due dates, checklist progress, and active-execution context. Search, label Any/All matching, due-date filters, and per-lane sorting help narrow the current project's work; filter counts reflect the visible cards. Labels and due dates are persisted and remain available after reload. A task details drawer edits title, description, checklist, labels, and due date, while the full task workspace remains the place to start an agent session, continue a conversation, request changes, or approve a review. Board interactions never start an execution or move a task between lifecycle states. Tasks enter In Progress only after an explicit Start session action, and human approval is still required to move Review to Done.

## MVP workflow

1. Create a project and connect it to a registered repository workspace.
2. Create a task. New tasks remain **Open** until a person starts execution.
3. Start an OpenCode session, select a model, and chat with the agent.
4. Resolve permission and structured decision requests from the global **Action Required** inbox.
5. When execution stops, the task moves to **Review**. Approve it to reach **Done**, or request changes to create a follow-up execution under the same task.

## Local development

Requirements: Node.js 22+, Bun 1.4.5, Docker Desktop, PowerShell 7 (`pwsh`), and an OpenCode service.

~~~powershell
bun install --frozen-lockfile
docker compose up -d postgres
bun run dev:stack
~~~

The launcher reads `.env.local`, applies migrations, starts Server and Agent Host, verifies workspace registration, and starts the Web dev server. Open `http://localhost:5173`. Stop everything with `bun run dev:stop`.

Run the quality gates separately:

~~~powershell
bun run typecheck
bun run lint
bun run test
bun run test:integration
~~~

See `docs/architecture/development-and-deployment.md` for the full deployment, backup, recovery, and troubleshooting guide.

## Container deployment status

~~~powershell
Copy-Item .env.example .env
# Edit .env: set unique random auth/host tokens, workspace path and OpenCode service credentials.
docker compose config --quiet
docker compose build
~~~

The images and Compose configuration can be built/validated. A full containerized execution deployment is not yet verified on Windows when OpenCode is bound to `127.0.0.1:28894`: the Agent Host container cannot reach that loopback-only listener. For a working local MVP, run PostgreSQL in Docker and run Server, Agent Host, and Web natively as described above. Do not change OpenCode's bind address or Windows Firewall without an explicit network/security decision.

PostgreSQL data is stored in the named `forgelane-postgres-data` volume. `docker compose down` preserves it; do not use `docker compose down -v` unless intentionally deleting all application data.

See docs/architecture/development-and-deployment.md for OpenCode networking, backups, recovery, and troubleshooting.

## Verification

~~~powershell
bun run typecheck
bun run lint
bun run test
bun run test:integration
bun run test:e2e
docker compose config
~~~

The Playwright workflow uses deterministic API fixtures for browser acceptance. PostgreSQL integration tests exercise real database transactions and constraints. A live OpenCode smoke test is still required for each deployment environment.
