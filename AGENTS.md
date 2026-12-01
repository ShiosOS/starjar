# Starjar — Engineering Rules

- Run `pnpm check` before every commit (`cf-typegen`, `typecheck`, `lint`, `deadcode`, `format:check`, `test:coverage`, `test:workers`, `build`).
- Runtime boundaries are enforced by `eslint.config.ts` and `tsconfig.*.json`:
  - `src/shared/domain/`: pure deterministic TypeScript only — zero external imports, zero ambient clocks (`Date.now`, `new Date()`), zero `Math.random`/`crypto`.
  - `src/shared/contracts/`: Valibot wire schemas shared between Worker request validation and browser response parsing.
  - `src/server/`: Cloudflare Worker (`worker.ts`), Durable Object SQLite repository (`household-do.ts`, `sqlite-household-repository.ts`), and server use cases (`use-cases/`). Never imports `src/client/`.
  - `src/client/application/`: plain TypeScript (`app-controller.ts`, `ports.ts`, `privacy-lock-service.ts`) — zero Vue imports, tested headlessly in Node.
  - `src/client/adapters/`: browser I/O (`http-api-client.ts`, WebCrypto, IndexedDB, WebSocket live sync, Push, QR). Only layer (alongside `src/server/cloudflare/`) allowed to touch `fetch`, `WebSocket`, `localStorage`, `sessionStorage`, or `indexedDB`.
  - `src/client/ui/`: thin Vue 3 UI (`bootstrap/main.ts` is the sole composition root; `watch`/`watchEffect`, `v-html`, imperative timers, and hardcoded palette/hex colors are banned).
- Prefer cohesive modules over thin pass-through wrappers.
- Style with semantic `@theme` tokens (`bg-surface-card`, `text-ink`, `text-accent`, etc.) and primitives under `src/client/ui/components/ui/`.
- See `GLOSSARY.md` for domain terms, `SECURITY.md` for the threat model, and `docs/adr/` for architecture decisions.
- When a mistake repeats, encode the fix as a type, ESLint rule, or test instead of adding more prose here.
