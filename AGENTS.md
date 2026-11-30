# Our Points — Engineering Rules

- Run `pnpm check` before every commit (`cf-typegen`, `typecheck`, `lint`, `deadcode`, `format:check`, `test`, `build`).
- Runtime-split architecture enforced mechanically by `eslint.config.ts` and `tsconfig.*.json`:
  - `src/shared/domain/`: pure deterministic TypeScript only — zero external imports, zero ambient clocks (`Date.now`, `new Date()`), zero `Math.random`/`crypto`.
  - `src/shared/contracts/`: single-source-of-truth Valibot wire schemas derived from domain constants.
  - `src/server/`: Cloudflare Worker (`worker.ts`), Durable Object SQLite repository (`household-do.ts`, `sqlite-household-repository.ts`), and server use cases (`use-cases/`). Never imports `src/client/`.
  - `src/client/application/`: plain framework-free TypeScript (`app-controller.ts`, `ports.ts`, `privacy-lock-service.ts`) — zero Vue imports, testable headlessly in Node.
  - `src/client/adapters/`: browser I/O adapters (`http-api-client.ts`, WebCrypto, IndexedDB, WebSocket live sync, Push, QR). Only layer (plus `src/server/cloudflare/`) allowed to touch `fetch`, `WebSocket`, `localStorage`, `sessionStorage`, `indexedDB`.
  - `src/client/ui/`: thin Vue 3 PWA (`bootstrap/main.ts` is the sole composition root; `watch`/`watchEffect`, `v-html`, imperative timers, and hardcoded Tailwind palette/hex colors are banned).
- Prefer deep, cohesive modules with minimal DI over shallow pass-through wrappers or one-off service layers.
- Style with Tailwind CSS v4 semantic `@theme` tokens (`bg-surface-card`, `text-ink`, `text-accent`, etc.) and primitives under `src/client/ui/components/ui/`.
- See `GLOSSARY.md` for domain terms and `docs/adr/` for architectural decisions.
- Whenever a recurring mistake appears, encode the fix as a type, ESLint rule, or test rather than adding prose here.
