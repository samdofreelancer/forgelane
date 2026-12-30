# OpenCode integration decision

**Verified baseline:** OpenCode CLI 2.4.5 and @opencode/client 2.4.5 on Windows. The Agent Host is a Node.js process; ForgeLane talks to OpenCode through its supported HTTP API.

## Connection model

The Host connects to the user's existing OpenCode shared background service rather than starting a second isolated opencode serve process. An isolated server was experimentally verified to be healthy but returned no configured providers/models, while the shared service returned the user's configured model catalog. Reusing the shared service also preserves the user's provider authentication and OpenCode session context.

The Host resolves the connection through supported CLI commands:

- opencode service status — get the active service URL.
- opencode service start — start the service only if status indicates it is unavailable.
- opencode service get password — retrieve the service password without exposing it to the browser.

The HTTP client is created with OpenCode.make from @opencode/client. OpenCode's documented Basic Auth username is opencode; the Host supplies the password in an Authorization header. If connecting to a separately managed server, configure OPENCODE_BASE_URL and OPENCODE_PASSWORD explicitly.

The Agent Host binds to 127.0.0.1 by default. Remote access should be provided through a trusted HTTPS reverse proxy or Tailscale Serve, not by exposing the Host's plain HTTP listener directly to a LAN.

## User-managed connection

The Settings page exposes one global OpenCode connection for all workspaces registered with the Agent Host. The browser calls the Server; the Server uses its Host-authenticated client to proxy status and control requests. The browser never receives the Host token, OpenCode password, or a password-bearing connection URL.

The Host persists `openCodeAutoConnect` in its application state file. `FORGELANE_HOST_STATE_PATH` can override the default `~/.forgelane/agent-host-state.json`. A missing state file defaults auto-connect to enabled for compatibility. Docker Compose stores this file in the `forgelane-host-data` volume.

- Enabling Auto-connect persists the preference and attempts to connect immediately; an enabled preference is retried at the next Host startup.
- Connect attaches to the configured OpenCode service using the existing CLI discovery/start flow or the existing environment-based connection override. Manual Connect does not enable Auto-connect.
- Disconnect disables Auto-connect and closes ForgeLane's provider client and event forwarder. It does not stop the shared OpenCode service.
- Disconnect is rejected while any ForgeLane execution is starting or running. The user must let the execution finish or stop it through its task workflow first.
- The Agent Host remains available when OpenCode is disconnected or unavailable. Provider-dependent operations return an explicit unavailable error, while status distinguishes Host reachability from OpenCode connection state.
- Host status includes connection state, optional version, auto-connect preference, and a safe message; it never includes OpenCode credentials.

## Supported API operations used by the adapter

| ForgeLane capability | OpenCode API |
|---|---|
| Health/version | server.info |
| Create/resume session | session.create, session.get |
| Current execution status | session.active |
| Send/interrupt | session.prompt, session.interrupt |
| Read conversation history | message.list |
| Model discovery | model.list |
| Permission inbox/decision | permission.list, permission.reply |
| Structured decision forms | session.form.list, session.form.get, session.form.reply, session.form.cancel |
| Live provider events | event.subscribe |

Model discovery queries model.list by workspace location and filters type === 'chat' client-side. Passing types: ['chat'] to the 2.4.5 API returned an empty result during live verification, while omitting that filter returned the configured catalog.

## Event and approval semantics

- Every normalized event retains its complete original OpenCode payload. Unknown event types are forwarded unchanged so future OpenCode events are not silently discarded.
- Permission decisions use OpenCode's native once, always, and reject values.
- Interactive questions use OpenCode session forms, not a synthetic permission response.
- Provider capabilities are explicit. The Host rejects an approval command with 501 unsupported_capability if a future provider does not support that interaction.

## Storage and security boundaries

- ForgeLane PostgreSQL remains the source of truth for projects, tasks, executions, normalized events, approvals, and audit history.
- OpenCode owns its own provider session state. ForgeLane does not read, write, or depend on OpenCode's internal database.
- The Host accepts only opaque workspace IDs registered in its allow-list. It resolves each ID to a canonical directory at startup; commands cannot supply arbitrary filesystem paths.
- Host requests require a per-install bearer secret, compared using constant-time digest comparison. The secret is not returned to the browser.
- OpenCode's service password remains in the Host process and is used only for the Host-to-OpenCode connection.

## Live verification performed

Against the existing OpenCode shared service:

- server.info returned version 2.4.5.
- model.list returned 30 models.
- A temporary session was created, fetched again, inspected as idle, and its empty message, permission, and question lists were read successfully.
- The temporary smoke-test session was deleted through opencode session delete.
- No prompt was submitted, so the smoke test did not trigger model execution.
