# ForgeLane Development and Deployment

## Windows development with a local OpenCode service

The recommended Windows development topology keeps the Agent Host on the Windows host so it can reach the existing OpenCode service bound to `127.0.0.1:28894`.

1. Start PostgreSQL without recreating or deleting its persistent volume:

   ```powershell
   docker compose up -d postgres
   ```

2. Start the Server, Agent Host, and Web app from the repository root in separate terminals:

   ```powershell
   bun run --filter @forgelane/server dev
   bun run --filter @forgelane/host dev
   bun run --filter @forgelane/web dev
   ```

3. Configure the local processes with the values below. Keep tokens in the local `.env` file or process environment; never put them in the Web bundle.

   | Variable | Local value |
   | --- | --- |
   | `FORGELANE_SERVER_BIND` | `127.0.0.1` |
   | `FORGELANE_HOST_BIND` | `127.0.0.1` |
   | `PORT` (Server) | `3001` |
   | `PORT` (Host) | `4321` |
   | `FORGELANE_HOST_URL` | `http://127.0.0.1:4321` |
   | `FORGELANE_SERVER_URL` | `http://127.0.0.1:3001` |
   | `OPENCODE_BASE_URL` | `http://127.0.0.1:28894` |
   | `DATABASE_URL` | PostgreSQL connection for the Compose `postgres` service |

4. Retrieve the OpenCode service password at runtime with `opencode service get password`. Do not copy it into source files or print it in logs.

## Containerized Agent Host limitation

The Compose Host container is configured to reach OpenCode at `host.docker.internal:28894`. The current Windows OpenCode service listens on loopback (`127.0.0.1`), which is not reachable through the Docker bridge gateway. A container connectivity probe confirmed that the connection is refused.

Do not change the shared OpenCode service bind address, Windows Firewall, or network exposure automatically. Until a separately approved network configuration makes OpenCode reachable from the container, use the native Windows Agent Host topology above. The Docker images and Compose configuration can be built/validated, but a full containerized execution workflow is not considered deployed or verified on this machine.

## Persistent data safety

- PostgreSQL data lives in the `forgelane-postgres-data` named volume.
- Use `docker compose stop`, `docker compose start`, or targeted service recreation when needed.
- Never use `docker compose down -v` for routine development or deployment; it deletes the product database volume.
- OpenCode's internal database is not used by ForgeLane and must not be read or modified by ForgeLane.
