# Our Points

Private, $0/month, end-to-end encrypted two-person household tasks, rules, and rewards app (for parent & kid, partners, or roommates) running on Cloudflare Workers + SQLite Durable Objects.

## Architecture

Built with **Domain-Driven Design (DDD)**, **Hexagonal Architecture**, and **Outside-In BDD/TDD**:

- `src/domain/` — Pure TypeScript aggregates, value objects, domain errors, and events (zero external imports).
- `src/application/` — Use cases and port interfaces.
- `src/infrastructure/` — Cloudflare Workers (Hono + Valibot), SQLite Durable Objects, native Web Crypto (AES-256-GCM + RFC 8291 VAPID), and sync adapters.
- `src/presentation/` — Mobile-first Vue 3 + Tailwind CSS v4 PWA for iOS & Android.

## Development

```bash
pnpm install
pnpm cf-typegen
pnpm dev
```

## Verification

Every change must pass the deterministic check gate:

```bash
pnpm check
```

This runs strict TypeScript (`tsc` + `vue-tsc`), ESLint (DDD layer boundaries + no-slop rules), Prettier formatting, Vitest (unit, guardrail, and Cloudflare Workers runtime suites), and the production build.
