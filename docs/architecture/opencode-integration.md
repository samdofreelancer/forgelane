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
