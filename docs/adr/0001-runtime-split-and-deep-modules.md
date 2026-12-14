# ADR-0001: Runtime-split layout, cohesive modules, and automated guardrails

- **Status**: Accepted
- **Date**: 2026-11-30 (updated 2026-12-14 for cohesive module splits)

## Context

Earlier versions of Starjar grouped files into generic `domain / application / infrastructure / presentation` folders. As features grew, two practical problems showed up:

1. **Mixed runtimes**: Browser code and Cloudflare Durable Object code sat next to each other in `src/application/` and `src/infrastructure/`, making it too easy to import browser or server APIs across the boundary.
2. **Oversized files and prop drilling**: Early HTTP and session wrappers leaked abstractions, while monolithic shell, repository, and controller files made state transitions harder to read and maintain.

## Decision

1. **Split code by runtime (`src/{shared,server,client}`)**:
   - `src/shared/domain/`: pure TypeScript domain logic (zero I/O, zero ambient clock or randomness).
   - `src/shared/contracts/`: Valibot wire schemas shared by Worker request validation and browser response parsing.
   - `src/server/`: Cloudflare Worker (`worker.ts`, `worker-helpers.ts`, `worker-jar-routes.ts`), Durable Object SQLite repository (`household-do.ts`, `sqlite-household-repository.ts`, `sqlite-mappers.ts`, `sqlite-migrations.ts`), and server use cases (`use-cases/`).
   - `src/client/application/`: plain-TypeScript `AppController` (`app-controller.ts`) organized with cohesive domain-free collaborators (`controller-types.ts`, `workspace-codec.ts`, `workspace-mutations.ts`, `jar-admin-actions.ts`, `offline-queue-runner.ts`, `workspace-export.ts`, `push-dispatcher.ts`) and consolidated port definitions (`ports.ts`). It keeps the raw encryption key private, cancels stale async refreshes with a request epoch counter, updates the encrypted offline cache, and dispatches encrypted push events.
   - `src/client/adapters/`: browser I/O adapters (HTTP client, WebCrypto, IndexedDB, WebSocket sync, Push, QR, and the standalone in-memory demo runtime).
   - `src/client/ui/`: thin Vue 3 components reading `AppController` via `provide`/`inject` (`use-app.ts`), with `App.vue`, `AppSheetHost.vue`, and `active-sheet.ts` keeping shell state and modal routing cleanly separated and `:key="state.member.slot"` stable on Settings.

2. **Prefer cohesive collaborators over thin pass-through wrappers**:
   - Route HTTP calls directly to the `HOUSEHOLD_DO` stub across `worker.ts` and `worker-jar-routes.ts`.
   - Share one `runIdempotentCommand` helper across all idempotent server use cases.
   - Keep browser HTTP calls consolidated in `createHttpApiClient`.

3. **Enforce boundaries in CI (`pnpm check`)**:
   - ESLint checks runtime import boundaries, pure-domain determinism, plain-TS controller isolation, explicit error handling (no silent catch returns), semantic CSS tokens, and zero dead code (`knip`).

## Consequences

- **Upside**: Client flows run headlessly in Node unit tests in milliseconds, raw encryption keys never touch Vue props, server/client cross-imports fail linting immediately, and cohesive sub-modules keep each layer readable as features grow.
- **Trade-off**: Strict boundary and lint rules require disciplined placement when adding new adapters or UI sheets, rather than mixing UI and controller concerns.
