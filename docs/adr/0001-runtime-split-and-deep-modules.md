# ADR-0001: Runtime-Split Layout, Cohesive Modules, and Automated Guardrails

- **Status**: Accepted
- **Date**: 2026-11-30

## Context

Earlier versions of Starjar grouped files into generic `domain / application / infrastructure / presentation` folders. As features grew, two practical problems showed up:

1. **Mixed runtimes**: Browser code and Cloudflare Durable Object code sat next to each other in `src/application/` and `src/infrastructure/`, making it too easy to import browser or server APIs across the boundary.
2. **Thin wrappers and prop drilling**: Seven tiny HTTP files, five small session services, and a 1,199-line `App.vue` passed 16 props—including the raw household encryption key—through Vue components. Live WebSocket refreshes also re-keyed Settings and wiped unsaved form edits.

## Decision

1. **Split code by runtime (`src/{shared,server,client}`)**:
   - `src/shared/domain/` — pure TypeScript domain logic (zero I/O, zero ambient clock or randomness).
   - `src/shared/contracts/` — Valibot wire schemas shared by Worker request validation and browser response parsing.
   - `src/server/` — Cloudflare Worker (`worker.ts`), Durable Object SQLite repository (`household-do.ts`, `sqlite-household-repository.ts`), and server use cases (`use-cases/`).
   - `src/client/application/` — one plain-TypeScript `AppController` (`app-controller.ts`) and consolidated port definitions (`ports.ts`). It keeps the raw encryption key private, cancels stale async refreshes with a request epoch counter, updates the encrypted offline cache, and dispatches encrypted push events.
   - `src/client/adapters/` — browser I/O adapters (HTTP client, WebCrypto, IndexedDB, WebSocket sync, Push, QR).
   - `src/client/ui/` — thin Vue 3 components reading `AppController` via `provide`/`inject` (`use-app.ts`), keeping `:key="state.member.slot"` stable on Settings.

2. **Prefer cohesive modules over pass-through layers**:
   - Wire Hono routes directly to the `HOUSEHOLD_DO` stub in `worker.ts`.
   - Share one `runIdempotentCommand` helper across all idempotent server use cases.
   - Keep all browser HTTP calls in one `createHttpApiClient`.

3. **Enforce boundaries in CI (`pnpm check`)**:
   - ESLint checks runtime import boundaries, pure-domain determinism, plain-TS controller isolation, explicit error handling (no silent catch returns), semantic CSS tokens, and zero dead code (`knip`).

## Consequences

- **Upside**: Client flows run headlessly in Node unit tests in milliseconds, raw encryption keys never touch Vue props, and server/client cross-imports fail linting immediately.
- **Trade-off**: `app-controller.ts` is intentionally one larger cohesive file rather than several small services, prioritizing clear state transitions and race-condition guards over extra indirection.
