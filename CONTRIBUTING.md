# Contributing to Starjar

Thank you for your interest in contributing to Starjar.

## Local Setup

Requires Node.js 22+ and `pnpm`:

```bash
pnpm install
cp .dev.vars.example .dev.vars   # enables DEV_AUTH_BYPASS=true locally
pnpm dev
```

Open `http://localhost:5173` in two browser tabs and use the local dev switcher bar to test Organizer and Earner flows side by side over real WebCrypto, IndexedDB, and WebSockets.

## Architecture & Guardrails

Starjar enforces strict runtime boundaries via `eslint.config.ts` and separate `tsconfig.*.json` projects (see [`AGENTS.md`](AGENTS.md), [`GLOSSARY.md`](GLOSSARY.md), and [`docs/adr/`](docs/adr/)):

- `src/shared/domain/` — pure deterministic TypeScript (zero I/O, zero ambient clock or randomness).
- `src/shared/contracts/` — Valibot wire schemas shared between Worker validation and client parsing.
- `src/server/` — Cloudflare Worker, SQLite Durable Object, and server use cases (never imports `src/client/`).
- `src/client/application/` — framework-free `AppController` tested headlessly in Node (zero Vue imports).
- `src/client/adapters/` — browser I/O (HTTP, WebCrypto, IndexedDB, WebSocket, Web Push, QR).
- `src/client/ui/` — thin Vue 3 UI styled with semantic `@theme` tokens (no hardcoded palette/hex colors, no `v-html`, no `watch`/`watchEffect`).

## Before Opening a Pull Request

Run the full verification suite locally:

```bash
pnpm check        # cf-typegen, typecheck, lint, knip deadcode, format, unit coverage, Worker DO tests, build
pnpm test:smoke   # optional local Chromium E2E smoke test (requires Python + Playwright)
```

Keep PRs focused, update tests alongside behavior changes, and include a clear summary of what changed and why.

## Reporting Security Issues

Please do not open public issues for security vulnerabilities. Report them privately using [GitHub Security Advisories](https://github.com/ShiosOS/starjar/security/advisories/new) (see [`SECURITY.md`](SECURITY.md)).
