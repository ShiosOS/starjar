# ADR-0001: Runtime-Split Layout, Deep Modules, and Deterministic Guardrails

- **Status**: Accepted
- **Date**: 2026-11-30

## Context

Early iterations of Our Points organized code into generic `domain / application / infrastructure / presentation` directories. While that kept pure domain rules isolated, two structural issues emerged as features grew across v0.1–v1.0:

1. **Blurred runtime boundaries**: Browser-only client services and Cloudflare Durable Object server use cases lived side-by-side inside `src/application/`, while browser adapters and Worker code shared `src/infrastructure/`.
2. **Shallow pass-through fragmentation & bloated shell**: Seven small HTTP client adapters, five thin client session services, and a 1,199-line `App.vue` shell drilled 16 props (including raw encryption keys `rawKey`) through Vue components. Live WebSocket version bumps also re-keyed `ProfileSettingsPage`, discarding unsaved edits.

## Decision

1. **Explicit Runtime Split (`src/{shared,server,client}`)**:
   - `src/shared/domain/` — pure, deterministic TypeScript entities and value objects.
   - `src/shared/contracts/` — single-source-of-truth Valibot wire schemas shared by Worker request validation and browser response parsing.
   - `src/server/` — Cloudflare Worker (`worker.ts`), Durable Object + SQLite unit of work (`household-do.ts`, `sqlite-household-repository.ts`), and server use cases (`use-cases/`).
   - `src/client/application/` — one deep, framework-free TypeScript `AppController` (`app-controller.ts`) and consolidated ports (`ports.ts`). Owns the household key privately (exposing only `getRecoveryKey()` and `generatePairingQr()`), request-epoch cancellation for out-of-order refreshes, inline Activity patching on mutations, offline cache persistence, and partner push dispatch.
   - `src/client/adapters/` — browser I/O adapters (`http-api-client.ts`, WebCrypto, IndexedDB, WebSocket live sync, Push, QR).
   - `src/client/ui/` — thin Vue 3 shell and components consuming `AppController` via `provide`/`inject` (`use-app.ts`), with stable `:key="state.partner.slot"` on Settings.

2. **Minimal-DI Deep Modules**:
   - Keep `worker.ts` routes directly on Hono with `HOUSEHOLD_DO` middleware rather than an extra gateway relay.
   - Share one `runIdempotentCommand` helper across all idempotent server use cases.
   - Collapse all browser HTTP calls into one `createHttpApiClient` implementing `ClientApiPort`.

3. **Mechanical Guardrails**:
   - Enforce runtime boundaries, pure-domain determinism (no ambient clock/randomness), plain-TS controller (no `vue`), timer/I/O isolation, explicit error handling (no bare `catch {}`), Tailwind `@theme` token usage, and zero dead code (`knip`) in `pnpm check`.

## Consequences

- **Positive**: Client workflows run headlessly in Node via `AppController` unit tests in milliseconds; `rawKey` never enters Vue component props; server and client bundles cannot accidentally cross-import; dead code and style drift fail CI immediately.
- **Trade-off**: `app-controller.ts` is a larger cohesive module than five tiny session files, intentionally favoring locality of state transitions and race-condition guards over indirection.
