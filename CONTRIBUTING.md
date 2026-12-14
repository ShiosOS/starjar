# Contributing to Starjar

Thank you for contributing to Starjar.

## Local setup

Requires Node.js 22+ and `pnpm`:

```bash
pnpm install
pnpm dev
```

`pnpm dev` enables `DEV_AUTH_BYPASS` automatically inside local Vite dev sessions. Open `http://localhost:5173` in two browser tabs and use the local dev switcher bar to test Organizer and Earner flows side by side over real WebCrypto, IndexedDB, and WebSockets. To preview the standalone browser demo bundle, run `pnpm build:demo`.

## Architecture and guardrails

Starjar enforces runtime boundaries with `eslint.config.ts` and separate `tsconfig.*.json` projects (see [`AGENTS.md`](AGENTS.md), [`GLOSSARY.md`](GLOSSARY.md), and [`docs/adr/`](docs/adr/)):

- `src/shared/domain/` holds pure deterministic TypeScript with zero I/O, ambient clocks, or randomness.
- `src/shared/contracts/` holds Valibot wire schemas shared between Worker validation and client parsing.
- `src/server/` holds the Cloudflare Worker, SQLite Durable Object, and server use cases. It never imports `src/client/`.
- `src/client/application/` holds the framework-free `AppController`, tested headlessly in Node with zero Vue imports.
- `src/client/adapters/` holds browser I/O for HTTP, WebCrypto, IndexedDB, WebSocket, Web Push, QR codes, and the interactive static demo runtime.
- `src/client/ui/` holds thin Vue 3 components styled with semantic `@theme` tokens (no hardcoded palette or hex colors, no `v-html`, and no `watch` or `watchEffect`).

## Before opening a pull request

Run the full verification suite locally:

```bash
pnpm check        # cf-typegen, typecheck, lint, knip deadcode, format, unit coverage, Worker DO tests, build
pnpm test:smoke   # optional local Chromium E2E smoke test (requires Python + Playwright)
```

Keep PRs focused, update tests alongside behavior changes, and include a clear summary of what changed and why.

## Reporting security issues

Do not open public issues for security vulnerabilities. Report them privately using [GitHub Security Advisories](https://github.com/ShiosOS/starjar/security/advisories/new) (see [`SECURITY.md`](SECURITY.md)).
