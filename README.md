# Starjar

[![CI](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

Private, self-hosted household tasks, house rules, and rewards app for two people (parent & kid, partners, or roommates). Runs for **$0/month** on a single Cloudflare Worker + SQLite Durable Object, with **end-to-end client-side encryption** for every title, note, rule, and notification.

## Screenshots

|                  Light Mode · Tasks & Approvals                  |                       Dark Mode · House Rules                        |                      Light Mode · Rewards Shop                       |
| :--------------------------------------------------------------: | :------------------------------------------------------------------: | :------------------------------------------------------------------: |
| ![Starjar Light Mode Tasks](docs/screenshots/01_tasks_light.png) | ![Starjar Dark Mode House Rules](docs/screenshots/02_rules_dark.png) | ![Starjar Light Mode Rewards](docs/screenshots/03_rewards_light.png) |

## What It Does

- **Tasks & Streaks**: One-off or recurring chores (daily, specific weekdays, weekly, or every N days), optional Organizer approval, 1-tap instant approval, optional encouraging notes, and send-back feedback.
- **Points & Quick Notes**: Positive or negative point balance ledger, customizable 1-tap Quick Notes presets (`+5 Helped with dinner`, `-5 Forgot chore`), and atomic role swaps (keep or reset balance).
- **House Rules & Make-Ups**: Calm read-only House Rules list for the Earner, quick Bonus/Slip actions for the Organizer, and pinned Make-Up follow-up tasks (0 points by default, or optional debt-relief restoration on sign-off).
- **Rewards Shop**: Custom rewards with stock limits, cooldowns, and an Organizer fulfillment/refund queue.
- **Privacy First**: Every human-readable string is AES-256-GCM encrypted in the browser with entity-bound AAD before leaving the device. Devices pair via QR code or Base32 + CRC-16 Backup Code. Supports encrypted Web Push with per-device Discreet Mode, an on-device PIN + background blur lock, encrypted offline cache, and local JSON export.

## Architecture

```mermaid
flowchart LR
  PhoneA["Member A Phone\n(Vue 3 PWA · WebCrypto · IndexedDB)"]
  PhoneB["Member B Phone\n(Vue 3 PWA · WebCrypto · IndexedDB)"]
  Access["Cloudflare Access\n(2-Email Zero Trust JWT)"]
  Worker["Cloudflare Worker\n(Hono + Valibot + CSP)"]
  DO["HouseholdDurableObject\n(SQLite · WebSocket Hibernation)"]

  PhoneA <-->|HTTPS + WS\nCiphertext + Point Math| Access
  PhoneB <-->|HTTPS + WS\nCiphertext + Point Math| Access
  Access <--> Worker
  Worker <--> DO
```

Code is split strictly by runtime boundary (enforced by ESLint and separate `tsconfig.*.json` builds):

- `src/shared/domain/` — Pure, deterministic TypeScript entities and value objects (zero I/O, zero ambient clock or randomness).
- `src/shared/contracts/` — Single-source-of-truth Valibot wire schemas shared by Worker request validation and browser response parsing.
- `src/server/` — Cloudflare Worker (`worker.ts`), SQLite Durable Object (`household-do.ts`, `sqlite-household-repository.ts` with versioned `schema_migrations`), and server use cases (`use-cases/`).
- `src/client/application/` — Framework-free TypeScript `AppController` (`app-controller.ts`) that owns the household key, sync, offline cache, and optimistic updates (tested headlessly in Node).
- `src/client/adapters/` — Browser I/O adapters (HTTP client, WebCrypto, IndexedDB, WebSocket live sync, Web Push, QR scanner/generator).
- `src/client/ui/` — Mobile-first Vue 3 + Tailwind CSS v4 PWA using semantic theme tokens (`minimal` warm stone/charcoal and `warm` cream/rose).

See [`SECURITY.md`](SECURITY.md) for the full threat model and honest limitations, and [`docs/adr/`](docs/adr/) for short plain-English architecture decisions.

## 10-Second Local Walkthrough

Try both members locally in two browser tabs without a Cloudflare account:

```bash
pnpm install
cp .dev.vars.example .dev.vars   # enables DEV_AUTH_BYPASS=true locally
pnpm dev
```

1. Open `http://localhost:5173` in **Tab 1** (Member A). Pick a preset (e.g. **Partners** or **Parent & Kid**), tap **Start Household**, and copy the **Backup Code**.
2. Open `http://localhost:5173` in **Tab 2**, switch the top dev bar to **Member B**, and paste the Backup Code to pair.
3. Add a task, award a Quick Note bonus, or create a House Rule in Tab 1—Tab 2 decrypts and updates live over WebSocket.

## Self-Hosting ($0/month on Cloudflare)

Run the interactive setup wizard after authenticating Wrangler (`pnpm wrangler login`) and creating your 2-email Cloudflare Access application:

```bash
pnpm setup
```

`pnpm setup` writes a gitignored `wrangler.local.jsonc` (so `git pull` updates never conflict), generates VAPID push keys, uploads all 7 Cloudflare Worker secrets, builds, and deploys. See [`docs/DEPLOY.md`](docs/DEPLOY.md) for step-by-step instructions.

## Verification

```bash
pnpm check        # types, lint, knip deadcode, format, coverage >=80%, Worker DO tests, build
pnpm test:smoke   # real Chromium smoke test (WebCrypto + IndexedDB + WebSocket)
```

## License

[MIT](LICENSE)
