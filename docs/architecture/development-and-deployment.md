# ForgeLane Development and Deployment

## Windows development with a local OpenCode service

The recommended Windows development topology keeps the Agent Host on the Windows host so it can reach the existing OpenCode service bound to `127.0.0.1:28894`.

1. Start PostgreSQL without recreating or deleting its persistent volume:

   ```powershell
   docker compose up -d postgres
   ```

2. Start the Server, Agent Host, and Web app from the repository root with the shared launcher:

   ```powershell
   bun run dev:stack
   ```

   The launcher uses PowerShell 7 (`pwsh`), reads `.env.local`, creates `FORGELANE_HOST_TOKEN` once if missing, and passes that exact value to both Server and Host. It applies pending database migrations before starting application services, waits for Server and Host health checks, then verifies every workspace configured in `FORGELANE_WORKSPACES` is visible through `GET /api/workspaces`. A healthy HTTP process without registered workspaces is not considered a ready stack. It reuses an already-running Web dev server. Use `bun run dev:restart` (equivalent to `bun run dev:stack -- -Restart`) to restart only the Server and Host listeners before launching them again. Install PowerShell 7 if `pwsh` is not available; Windows PowerShell 5.1 is not supported by this launcher.

   Stop the Server, Agent Host, and Web dev processes started for this checkout with:

   ```powershell
   bun run dev:stop
   ```

   The stop script follows each service's process tree and verifies the checkout path before terminating its Bun runner. It leaves unrelated processes occupying the same ports untouched and reports them instead.

   The launcher also waits up to 90 seconds for the PostgreSQL host/port in `DATABASE_URL` to accept TCP connections. This is intentional: Windows starts WSL/Docker asynchronously at logon. The native Agent Host uses `opencode service status` and starts the OpenCode service itself if it is not already running.

3. Configure local-only values in `.env.local` (this file is git-ignored). At minimum, set `DATABASE_URL`; do not put secrets in source files or the Web bundle.

   | Variable | Local value |
   | --- | --- |
   | `FORGELANE_HOST_TOKEN` | Generated and persisted by `scripts/dev.ps1`; do not rotate per launch |
   | `FORGELANE_SERVER_BIND` | `127.0.0.1` |
   | `FORGELANE_HOST_BIND` | `127.0.0.1` |
   | `PORT` (Server) | `3001` |
   | `PORT` (Host) | `4321` |
   | `FORGELANE_HOST_URL` | `http://127.0.0.1:4321` |
   | `FORGELANE_SERVER_URL` | `http://127.0.0.1:3001` |
   | `OPENCODE_BASE_URL` | `http://127.0.0.1:28894` |
   | `DATABASE_URL` | PostgreSQL connection for the Compose `postgres` service |

4. Retrieve the OpenCode service password at runtime with `opencode service get password`. Do not copy it into source files or print it in logs.

5. A Project must reference a workspace currently registered by Agent Host. If a Project Board reports `Workspace disconnected`, its saved workspace ID is not present in the Host's current registry. Re-register the original workspace ID in `FORGELANE_WORKSPACES` (pointing to its actual repository directory) or deliberately migrate that Project to its correct workspace; do not blindly assign all old Projects to `workspace-main`.

## Containerized Agent Host limitation

The Compose Host container is configured to reach OpenCode at `host.docker.internal:28894`. The current Windows OpenCode service listens on loopback (`127.0.0.1`), which is not reachable through the Docker bridge gateway. A container connectivity probe confirmed that the connection is refused.

Do not change the shared OpenCode service bind address, Windows Firewall, or network exposure automatically. Until a separately approved network configuration makes OpenCode reachable from the container, use the native Windows Agent Host topology above. The Docker images and Compose configuration can be built/validated, but a full containerized execution workflow is not considered deployed or verified on this machine.

## Persistent data safety

- PostgreSQL data lives in the `forgelane-postgres-data` named volume.
- Use `docker compose stop`, `docker compose start`, or targeted service recreation when needed.
- Never use `docker compose down -v` for routine development or deployment; it deletes the product database volume.
- OpenCode's internal database is not used by ForgeLane and must not be read or modified by ForgeLane.
