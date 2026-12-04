# Starjar

[![CI](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

Starjar is a self-hosted household tasks, house rules, and rewards app. It runs on Cloudflare's free tier on one Worker and one SQLite Durable Object. The browser encrypts every title, note, rule, custom theme, and push notification with AES-256-GCM before sending it to the server.

## Screenshots

![Minimal light desktop workspace](docs/screenshots/01_desktop_workspace.png)

|                Minimal light, tasks and goal                |                    Lottie dark, tasks                     |                     Warm light, rewards                     |                    Minimal dark, Jar switcher                     |
| :---------------------------------------------------------: | :-------------------------------------------------------: | :---------------------------------------------------------: | :---------------------------------------------------------------: |
| ![Minimal light tasks](docs/screenshots/01_tasks_light.png) | ![Lottie dark tasks](docs/screenshots/02_lottie_dark.png) | ![Warm light rewards](docs/screenshots/03_rewards_warm.png) | ![Multi-Jar switcher](docs/screenshots/04_multi_jar_switcher.png) |

## What Starjar does

- **Per-Jar encryption and invites.** Each Jar has its own 256-bit key, point balance, and Co-Organizers. Copy tasks, rules, and rewards into a new Jar, and invite or revoke members in the app without editing Cloudflare Access.
- **Tasks and approvals.** Schedule one-off or recurring chores daily, on selected weekdays, weekly, or every N days. Track streaks with pause mode, and approve completed tasks with an optional note in one click.
- **Points and house rules.** Log bonuses, deductions, quick notes, and one-click reversals on an append-only ledger. Pair house rules with quick bonus or slip actions, pinned make-up tasks, emoji reactions, weekly recaps, and Organizer/Earner role swaps.
- **Rewards and preview mode.** Set reward costs, stock limits, and cooldowns, manage a delivery and refund queue, and pin one goal to a progress bar. Organizers can inspect the read-only Earner view from Settings.
- **Responsive UI, themes, offline sync, and privacy.** Adapts from phones to tablets and two-column desktop screens. Choose Minimal, Warm, or Lottie in light or dark mode, or build and share encrypted custom themes. The browser queues offline edits in encrypted IndexedDB and replays them on reconnect. Each device supports Jar-scoped encrypted Web Push with quiet hours and a discreet lock screen, an on-device PIN lock, and local JSON export.

## Architecture

```mermaid
flowchart LR
  Devices["Member devices\nVue 3 PWA, WebCrypto, IndexedDB"]
  Access["Cloudflare Access\nEmail OTP JWT"]
  Worker["Cloudflare Worker\nHono, Valibot, strict CSP"]
  DO["HouseholdDurableObject\nMulti-Jar SQLite, WebSocket Hibernation"]

  Devices <-->|HTTPS and WebSocket\nCiphertext and point math| Access
  Access <--> Worker
  Worker <--> DO
```

ESLint and separate `tsconfig.*.json` projects enforce runtime boundaries across six directories:

- `src/shared/domain/` holds pure deterministic TypeScript entities with no I/O, clock, or randomness.
- `src/shared/contracts/` holds Valibot wire schemas shared between Worker validation and browser parsing.
- `src/server/` holds the Cloudflare Worker, SQLite Durable Object with versioned `schema_migrations`, and server use cases.
- `src/client/application/` holds the framework-free `AppController` for per-Jar keys, sync, optimistic updates, offline queue replay, and read-only preview guards.
- `src/client/adapters/` holds browser I/O for HTTP, WebCrypto, IndexedDB, WebSocket sync, Web Push, and QR codes.
- `src/client/ui/` holds the Vue 3 and Tailwind CSS v4 interface with semantic theme tokens and self-hosted fonts.

Read [SECURITY.md](SECURITY.md) for the threat model and limitations, [GLOSSARY.md](GLOSSARY.md) for domain terms, and [docs/adr/](docs/adr/) for architecture decisions.

## Local setup

Test two members locally in two browser tabs without a Cloudflare account:

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
```

1. Open `http://localhost:5173` in the first tab as Member A, pick a preset, start the household, and copy the Backup Code.
2. Open `http://localhost:5173` in the second tab, switch the top dev bar to Member B, and paste the Backup Code to pair.
3. Add a task, pin a reward, or create a second Jar in the first tab. The second tab decrypts and updates over WebSocket.

## Self-hosting

Sign in to Wrangler with `pnpm wrangler login`, create one Cloudflare Access application for your custom domain, and run the setup wizard:

```bash
pnpm setup
```

The wizard writes a gitignored `wrangler.local.jsonc`, generates VAPID push keys, builds and deploys the Worker, and uploads the six required secrets: `ADMIN_EMAIL`, `CF_ACCESS_AUD`, `CF_ACCESS_TEAM_DOMAIN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`. Read [docs/DEPLOY.md](docs/DEPLOY.md) for the full guide.

## Verification

```bash
pnpm check        # Types, lint, knip, format, unit coverage, Worker tests, and build
pnpm test:smoke   # Chromium end-to-end test for WebCrypto, IndexedDB, WebSocket, and CSP
```

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request.

## License

[MIT](LICENSE)
