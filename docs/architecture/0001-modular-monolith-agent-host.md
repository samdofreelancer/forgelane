# ADR 0001: Modular Monolith with a Separate Agent Host

- Status: Accepted
- Date: 2026-12-05

## Context

ForgeLane needs to coordinate coding tasks and agent executions while keeping workspace and process access away from the public-facing API. The first deployment is local-first, but the runtime may later move to another machine.

## Decision

Use a TypeScript modular monolith for the Web/API and a separately running Agent Host. The Server owns product domain rules, authorization, orchestration, and PostgreSQL persistence. The Host owns allow-listed workspace access and provider operations. The Web client communicates with the Server over REST and replayable SSE. OpenCode is accessed through its supported SDK/API behind a provider adapter.

## Consequences

- The Server never executes arbitrary workspace shell commands or reads arbitrary workspace files.
- The Host is authenticated through an explicit contract and accepts opaque registered workspace IDs.
- PostgreSQL is the ForgeLane source of truth; OpenCode's internal database is not used as product storage.
- The initial release remains a modular monolith rather than introducing microservices.
- Provider-specific behavior remains behind adapters without flattening useful native semantics.
