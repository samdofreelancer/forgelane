# ForgeLane Development and Deployment

This is the operational reference for running ForgeLane, deploying it with Docker Compose, and protecting its data. `README.md` links here for OpenCode networking, backups, recovery, and troubleshooting.

## 1. Topology

ForgeLane is a modular monolith (`Server`) plus a separate `Agent Host`:

| Process | Source | Responsibility | Default port |
| --- | --- | --- | --- |
| Web | `apps/web` | React SPA built with Vite; served by nginx in the Compose image | `5173` (dev) / `8080` (Compose) |
| Server | `apps/server` | Fastify API, domain rules, host authorization, PostgreSQL persistence, migration on boot | `3001` |
| Agent Host | `apps/host` | Allow-listed workspace access, OpenCode provider operations, event forwarding | `4321` |
| PostgreSQL | `postgres:16-alpine` | Source of truth for projects, tasks, executions, events, approvals | `5432` |

```
Browser
  ├── dev:    Vite 5173  ──/api proxy──┐
  └── compose: nginx 8080 ──/api───────┤
                                       ▼
                                  Server 3001 ◄──► Agent Host 4321 ──► OpenCode 28894
                                       │
                                       ▼
                                  PostgreSQL 5432
```

Boundaries that matter during deployment:

- The Web client talks only to the Server over REST and replayable SSE. It never talks to OpenCode or the filesystem directly.
- The Server never executes workspace commands or reads arbitrary workspace files.
- The Agent Host accepts only opaque workspace IDs from `FORGELANE_WORKSPACES`; it resolves them to canonical directories at startup.
- PostgreSQL is ForgeLane's source of truth. OpenCode owns its own session state and internal database; ForgeLane must not read or modify that database.

## 2. Prerequisites

- Node.js `>= 22.13.0`
- Bun `1.4.5` (`packageManager` in the root `package.json`)
- Docker Desktop with the Compose plugin (PostgreSQL for native mode, all services for Compose mode)
- PowerShell 7 (`pwsh`) for the native launcher. Windows PowerShell 5.1 is not supported by `scripts/dev.ps1`.
- An OpenCode CLI of the verified baseline (`2.4.5`) with a running shared service on the machine that runs the Agent Host.

## 3. Environment files

The repository uses two separate, git-ignored files. They are not interchangeable.

| File | Read by | Used for |
| --- | --- | --- |
| `.env.local` | `scripts/dev.ps1` only | Native development: `DATABASE_URL`, generated `FORGELANE_HOST_TOKEN`, optional overrides |
| `.env` | Docker Compose interpolation | Compose deployment: Postgres credentials, tokens, workspace path, OpenCode credentials, `WEB_PORT` |
| `.env.example` | Human template | Starting point for `.env`; never contains real secrets |

`.env` and `.env.*` are git-ignored (`.env.example` is the only exception). Do not put secrets in source files, the Web bundle, or shell history, and do not print tokens or the OpenCode password in logs.

## 4. Configuration reference

| Variable | Used by | Required | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | Server, Drizzle CLI | Native: yes; Compose: derived | `postgresql://user:password@host:5432/db` |
| `FORGELANE_HOST_TOKEN` | Server and Agent Host | Yes | Shared bearer secret, **at least 32 characters**; both sides must use the same value |
| `FORGELANE_SERVER_URL` | Agent Host | Recommended | Host → Server event forwarding; native `http://127.0.0.1:3001`, Compose `http://server:3001` |
| `FORGELANE_HOST_URL` | Server | Yes | Server → Host commands; native `http://127.0.0.1:4321`, Compose `http://host:4321` |
| `FORGELANE_SERVER_BIND` | Server | No | Defaults to `127.0.0.1`; Compose sets `0.0.0.0` inside the container |
| `FORGELANE_HOST_BIND` | Agent Host | No | Defaults to `127.0.0.1`; Compose sets `0.0.0.0` inside the container |
| `PORT` | Server / Agent Host | No | Defaults to `3001` and `4321`; the launcher sets both |
| `FORGELANE_WORKSPACES` | Agent Host (native) | Yes in native mode | JSON object `{"workspace-id":"/absolute/path"}` |
| `FORGELANE_WORKSPACE_PATH` | Compose | No | Host path mounted at `/workspace`; defaults to `.` |
| `OPENCODE_BASE_URL` | Agent Host | No | When set, `OPENCODE_PASSWORD` is also required; when omitted, the Host discovers the service through the CLI |
| `OPENCODE_PASSWORD` | Agent Host | No | OpenCode service password; never expose it to the browser |
| `OPENCODE_BIN` | Agent Host (native) | No | Defaults to `opencode` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Compose | No | Default to `forgelane`; change the password for any non-local environment |
| `WEB_PORT` | Compose | No | Host port for the nginx Web container; defaults to `8080` |
| `FORGELANE_AUTH_TOKEN` | Compose file only | No | Passed to the Server container, but **no current Server code reads it**. It is not user authentication (see §10). |
| `FORGELANE_TAILSCALE_ALLOWED_USERS` | `.env.example` only | No | Reserved; not read by current code |

## 5. Option A — Native Windows (recommended, verified)

Use this topology when OpenCode runs on Windows and listens on loopback (`127.0.0.1:28894`). The Agent Host stays on the Windows host so it can reach that listener.

1. Install dependencies:

   ```powershell
   bun install --frozen-lockfile
   ```

2. Start PostgreSQL without recreating or deleting its persistent volume:

   ```powershell
   docker compose up -d postgres
   ```

3. Create or edit `.env.local` at the repository root. At minimum set `DATABASE_URL`; the launcher creates `FORGELANE_HOST_TOKEN` once if it is missing. Do not rotate that token per launch.

   | Variable | Local value |
   | --- | --- |
   | `FORGELANE_HOST_TOKEN` | Generated and persisted by `scripts/dev.ps1` |
   | `DATABASE_URL` | PostgreSQL connection for the Compose `postgres` service |
   | `FORGELANE_SERVER_BIND` | `127.0.0.1` |
   | `FORGELANE_HOST_BIND` | `127.0.0.1` |
   | `FORGELANE_HOST_URL` | `http://127.0.0.1:4321` |
   | `FORGELANE_SERVER_URL` | `http://127.0.0.1:3001` |
   | `FORGELANE_WORKSPACES` | JSON map of workspace ID to absolute repository path |
   | `OPENCODE_BASE_URL` | `http://127.0.0.1:28894` (optional; otherwise CLI discovery) |

4. Start the Server, Agent Host, and Web app from the repository root:

   ```powershell
   bun run dev:stack
   ```

   The launcher:

   - uses PowerShell 7 (`pwsh`) and reads `.env.local`;
   - creates `FORGELANE_HOST_TOKEN` once if missing and passes that exact value to both Server and Host;
   - waits up to 90 seconds for the PostgreSQL host/port in `DATABASE_URL` to accept TCP connections (Windows starts WSL/Docker asynchronously at logon);
   - applies pending database migrations with `bun run --filter @forgelane/database db:migrate` and aborts before starting services if migration fails;
   - starts Server and Host, then waits for their `/health` endpoints;
   - verifies every workspace in `FORGELANE_WORKSPACES` is visible through `GET /api/workspaces`; a healthy HTTP process without registered workspaces is not considered a ready stack;
   - starts the Web dev server on `5173` or reuses an already-running one.

   The native Agent Host uses `opencode service status` and starts the OpenCode service itself if it is not already running.

5. Open the stack:

   | Service | URL |
   | --- | --- |
   | Web | `http://localhost:5173` |
   | Server | `http://127.0.0.1:3001` |
   | Agent Host | `http://127.0.0.1:4321` |

6. Restart only the Server and Host listeners before launching them again:

   ```powershell
   bun run dev:stack -- -Restart
   ```

7. Stop the Server, Agent Host, and Web dev processes started for this checkout:

   ```powershell
   bun run dev:stop
   ```

   The stop script follows each service's process tree and verifies the checkout path before terminating its Bun runner. It leaves unrelated processes occupying the same ports untouched and reports them instead.

Logs for launcher-started processes are written to `$env:TEMP\forgelane-dev-logs` (`server.out.log`, `server.err.log`, `host.*`, `web.*`).

Retrieve the OpenCode service password at runtime with `opencode service get password`. Do not copy it into source files or print it in logs.

A Project must reference a workspace currently registered by the Agent Host. If a Project Board reports `Workspace disconnected`, its saved workspace ID is not present in the Host's current registry. Re-register the original workspace ID in `FORGELANE_WORKSPACES` (pointing to its actual repository directory) or deliberately migrate that Project to its correct workspace; do not blindly assign all old Projects to `workspace-main`.

## 6. Option B — Docker Compose

Compose can build and run all four services. Read §8 before treating a Compose run as a full execution deployment.

1. Create the Compose environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Edit `.env` and set at least:

   - `POSTGRES_PASSWORD` to a long random value;
   - `FORGELANE_HOST_TOKEN` to a different random value of at least 32 characters;
   - `FORGELANE_WORKSPACE_PATH` to the repository directory the Agent Host may access;
   - `OPENCODE_BASE_URL` and `OPENCODE_PASSWORD` for a reachable OpenCode service (see §8).

3. Validate the rendered configuration and build the images:

   ```powershell
   docker compose config --quiet
   docker compose build
   ```

4. Start the stack:

   ```powershell
   docker compose up -d
   ```

5. Verify health and open the Web app:

   ```powershell
   docker compose ps
   Invoke-WebRequest http://127.0.0.1:3001/health
   Invoke-WebRequest http://127.0.0.1:4321/health
   Start-Process http://127.0.0.1:8080
   ```

   `WEB_PORT` in `.env` changes the Web host port. All published ports bind to `127.0.0.1`; the Agent Host is not published outside the Compose network.

6. Follow logs:

   ```powershell
   docker compose logs -f server host web postgres
   ```

7. Stop without deleting data:

   ```powershell
   docker compose stop
   # or, to stop and remove containers while keeping volumes:
   docker compose down
   ```

Compose service behaviour:

| Service | Build | Startup dependency | Published port |
| --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` | — | `127.0.0.1:5432` |
| `server` | `apps/server/Dockerfile` | Postgres healthy | `127.0.0.1:3001` |
| `host` | `apps/host/Dockerfile` | Server started | none (internal `4321`) |
| `web` | `apps/web/Dockerfile` (nginx) | Server healthy | `127.0.0.1:${WEB_PORT:-8080}` |

The nginx container proxies `/api/` to `http://server:3001` with response buffering disabled and a one-hour read timeout for SSE. SPA routes fall back to `index.html`.

The Server and Host images install dependencies with Bun and run the TypeScript entrypoints with `node --import tsx`. They are functional MVP images, not hardened production builds (see §11).

## 7. Startup order, migrations, and health checks

- **Compose order:** Postgres becomes healthy → Server starts and applies migrations → Host starts; Web waits for the Server to become healthy.
- **Native order:** launcher waits for PostgreSQL, runs `db:migrate`, starts Server and Host, waits for both health checks, verifies workspace registration, then starts or reuses Web.
- The Server also calls Drizzle's `migrate()` against `packages/database/drizzle` on every boot, so migrations are idempotent but must succeed for the process to start.
- Migrations are forward-only. Do not start multiple Server replicas against the same database during a migration window; run one migration owner before scaling.
- A process that answers `/health` but has no registered workspaces is not a usable stack. The native launcher enforces this; Compose users should check the Host registration through `GET /api/workspaces`.

## 8. Containerized Agent Host limitation

The Compose Host container is configured to reach OpenCode at `host.docker.internal:28894`. The current Windows OpenCode service listens on loopback (`127.0.0.1`), which is not reachable through the Docker bridge gateway. A container connectivity probe confirmed that the connection is refused.

Do not change the shared OpenCode service bind address, Windows Firewall, or network exposure automatically. Until a separately approved network configuration makes OpenCode reachable from the container, use the native Windows Agent Host topology in §5. The Docker images and Compose configuration can be built and validated, but a full containerized execution workflow is not considered deployed or verified on this machine.

If a reachable OpenCode service exists, set `OPENCODE_BASE_URL` and `OPENCODE_PASSWORD` in `.env` to that service. The Host then connects explicitly instead of discovering the local service through the CLI.

## 9. Persistent data, backup, and restore

- PostgreSQL data lives in the `forgelane-postgres-data` named volume.
- Use `docker compose stop`, `docker compose start`, or targeted service recreation when needed.
- **Never use `docker compose down -v`** for routine development or deployment; it deletes the product database volume.
- OpenCode's internal database is not used by ForgeLane and must not be read or modified by ForgeLane.

Take a logical backup from the repository root (the container provides `POSTGRES_USER` and `POSTGRES_DB`):

```powershell
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > forgelane-backup.sql
```

Restore into a stopped application stack:

```powershell
docker compose stop server host web

Get-Content .\forgelane-backup.sql -Raw |
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

docker compose up -d
```

Before relying on a backup, restore it into a scratch database and run `bun run test:integration` against that database. Store backups outside the repository and outside the Docker volume. A volume-only backup does not cover accidental `down -v` or a corrupted database.

## 10. Security and network exposure

- **The user-facing Server API has no user authentication.** The only authenticated endpoint is the Host event-ingest route, which uses `FORGELANE_HOST_TOKEN` as a bearer secret with constant-time digest comparison. `FORGELANE_AUTH_TOKEN` is passed by Compose but not read by current Server code, and `FORGELANE_TAILSCALE_ALLOWED_USERS` is not enforced.
- Do not expose the Server or Web port directly to the Internet or an untrusted LAN. The default binds are loopback, and the architecture expects a trusted HTTPS reverse proxy or Tailscale Serve for remote access.
- The Agent Host listener must not be exposed directly; call it only through the Server, which holds the shared token.
- Keep `FORGELANE_HOST_TOKEN`, `OPENCODE_PASSWORD`, and database credentials in `.env` / `.env.local` only. The OpenCode password stays in the Host process and is never sent to the browser.
- Rotate a token if it was ever committed, pasted into a log, or shared outside the machine.

## 11. Deployment checklist

```powershell
# Quality gates
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run test
bun run test:integration
docker compose config --quiet

# Native deployment
docker compose up -d postgres
bun run dev:stack
# Web: http://localhost:5173

# Compose deployment
docker compose build
docker compose up -d
# Web: http://127.0.0.1:${WEB_PORT:-8080}
```

Before calling an environment deployed:

1. `GET /health` returns 200 on Server and Agent Host.
2. `GET /api/workspaces` lists every workspace in `FORGELANE_WORKSPACES`.
3. The Web app loads and can create a project and task.
4. A live OpenCode smoke test succeeds for that environment (the Playwright suite uses deterministic fixtures and does not prove provider connectivity).
5. The database volume exists and a backup has been taken and test-restored.

Full verification suite:

```powershell
bun run typecheck
bun run lint
bun run test
bun run test:integration
bun run test:e2e
docker compose config
```

## 12. Troubleshooting

| Symptom | Likely cause | Action |
| --- | --- | --- |
| `pwsh is not recognized` | PowerShell 7 not installed or not on `PATH` | Install PowerShell 7 and rerun `bun run dev:stack` |
| `DATABASE_URL is missing from .env.local` | `.env.local` not configured | Add the PostgreSQL connection string |
| `PostgreSQL did not become reachable ... within 90 seconds` | Docker/WSL still starting, wrong host/port, Postgres container stopped | Start Docker Desktop, run `docker compose up -d postgres`, check `DATABASE_URL` |
| `Database migrations failed` | Invalid `DATABASE_URL`, unreachable database, conflicting migration | Fix connectivity; inspect the Drizzle error; never bypass the failure |
| `Port 3001/4321 is already occupied` | Another process or a stale ForgeLane runner | `bun run dev:stack -- -Restart`; if the process is not ForgeLane, stop it manually |
| `Agent Host did not register all configured workspaces` | Workspace path missing, invalid JSON, Host can't start | Check `FORGELANE_WORKSPACES`, path existence, Host logs in `$env:TEMP\forgelane-dev-logs` |
| `Workspace disconnected` in a Project Board | Project references a workspace ID not in the current Host registry | Re-register the original ID in `FORGELANE_WORKSPACES` or deliberately migrate the Project |
| Host returns `401` / `unauthorized` | Server and Host use different `FORGELANE_HOST_TOKEN`, or token shorter than 32 characters | Use the same token on both sides |
| Host can't reach OpenCode in Compose | OpenCode bound to loopback on Windows | Use the native Host (§5) or configure a reachable `OPENCODE_BASE_URL` + `OPENCODE_PASSWORD` |
| Web loads but `/api/*` returns 404/502 | Server not healthy, nginx/Vite proxy target wrong | Check Server `/health`, `docker compose ps`, proxy configuration |
| Compose services exit immediately | Missing required env (token/URL) or migration failure | `docker compose logs server host`; validate `.env` |
| Data disappeared after `docker compose down` | `-v` was used | Restore from backup; never use `down -v` routinely |

## 13. Known gaps

- Full containerized execution is unverified on Windows because OpenCode listens on loopback (§8).
- The user-facing API has no authentication, and `FORGELANE_AUTH_TOKEN` / `FORGELANE_TAILSCALE_ALLOWED_USERS` are not enforced by current code (§10).
- Server and Host images run TypeScript through `tsx` and include development dependencies; they are not hardened production images.
- There is no separate migration job or migration lock; avoid concurrent Server starts during schema changes.
- A live OpenCode smoke test is still required for each deployment environment.
