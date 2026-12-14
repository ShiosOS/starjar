# Starjar

[![CI](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

Starjar is a self-hosted household tasks, house rules, and rewards app for roommates, partners, and families. It runs on Cloudflare's free tier on one Worker and one SQLite Durable Object. Your browser encrypts every title, note, rule, custom theme, and push notification with AES-256-GCM before sending it to the server.

**Try the live demo:** [Open Starjar in your browser](https://shiosos.github.io/starjar/) (no login or server required; runs in-browser with Alex, Sam, Riley, real WebCrypto encryption, and one-click reset).

## See Starjar in action

![Animated walkthrough of Starjar showing a roommate household awarding points, checking history, viewing rules and rewards, switching Jars, changing themes, and previewing the Earner screen](docs/media/daily-flow.webp)

[Open the live interactive demo](https://shiosos.github.io/starjar/) | [Follow the setup walkthrough](docs/getting-started.md)

## Documentation

| Guide                                          | Use it when you want to                                                       |
| :--------------------------------------------- | :---------------------------------------------------------------------------- |
| [Get started](docs/getting-started.md)         | Set up your first Jar, link a second device, and finish one task to reward.   |
| [How-to guides](docs/how-to.md)                | Run recurring tasks, rules, rewards, multiple Jars, themes, and PIN locks.    |
| [Reference](docs/reference.md)                 | Look up presets, roles, tabs, schedules, settings, and encryption boundaries. |
| [How Starjar works](docs/how-starjar-works.md) | Understand Jar isolation, browser encryption, and offline sync.               |
| [Deploy on Cloudflare](docs/DEPLOY.md)         | Self-host Starjar on your own domain on Cloudflare's free tier.               |
| [Security](SECURITY.md)                        | Review the threat model, cryptography, and limits.                            |

## Screenshots

![Minimal light desktop workspace for a roommate household](docs/screenshots/01_desktop_workspace.png)

|                Minimal light, tasks and goal                |                    Lottie dark, tasks                     |                     Warm light, rewards                     |                    Minimal dark, Jar switcher                     |
| :---------------------------------------------------------: | :-------------------------------------------------------: | :---------------------------------------------------------: | :---------------------------------------------------------------: |
| ![Minimal light tasks](docs/screenshots/01_tasks_light.png) | ![Lottie dark tasks](docs/screenshots/02_lottie_dark.png) | ![Warm light rewards](docs/screenshots/03_rewards_warm.png) | ![Multi-Jar switcher](docs/screenshots/04_multi_jar_switcher.png) |

## What Starjar does

- **Private Jars and invites.** Each Jar has its own 256-bit key, balance, and Co-Organizers. Copy tasks, rules, and rewards into a new Jar, and invite or revoke people in the app without editing Cloudflare Access.
- **Tasks and approvals.** Schedule one-off tasks or repeat chores daily, on chosen weekdays, weekly, or on a day interval. Track streaks with pause mode, and approve submitted tasks with an optional note.
- **Points and house rules.** Log bonuses, deductions, quick notes, and reversals on an append-only ledger. Pair house rules with one-tap bonus or slip actions, emoji reactions, seven-day summaries, and role swaps.
- **Rewards and preview mode.** Set reward costs, stock limits, and cooldowns. Manage a delivery and refund queue, pin one goal to a progress bar, and inspect the read-only Earner screen from **Settings**.
- **Themes, offline sync, and device locks.** Adapt from phones to tablets and desktop screens. Pick Minimal, Warm, or Lottie in light or dark mode, or build encrypted custom themes. Offline edits queue in encrypted IndexedDB and sync on reconnect. Each device supports encrypted Web Push with quiet hours, a discreet lock screen, a PIN lock, and local JSON export.

## Try locally

Test two members on your computer without a Cloudflare account:

```bash
pnpm install
pnpm dev
```

`pnpm dev` enables local dev mode automatically (`DEV_AUTH_BYPASS` is injected only for local Vite dev sessions and never written to production config). Follow the [Get started tutorial](docs/getting-started.md) to set up a Jar and pair a second browser tab.

## Self-host on Cloudflare

Sign in to Wrangler with `pnpm wrangler login`, create one Cloudflare Access application for your custom domain, and run the setup wizard:

```bash
pnpm setup
```

Read [Deploy on Cloudflare](docs/DEPLOY.md) for the complete setup and update steps.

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

ESLint and separate `tsconfig.*.json` files enforce runtime boundaries across six directories:

- `src/shared/domain/` holds pure deterministic TypeScript entities with no I/O, clock, or randomness.
- `src/shared/contracts/` holds Valibot wire schemas shared between Worker validation and browser parsing.
- `src/server/` holds the Cloudflare Worker, SQLite Durable Object with versioned `schema_migrations`, and server use cases.
- `src/client/application/` holds the framework-free `AppController` for per-Jar keys, sync, optimistic updates, offline queue replay, and read-only preview guards.
- `src/client/adapters/` holds browser I/O for HTTP, WebCrypto, IndexedDB, WebSocket sync, Web Push, QR codes, and the interactive demo runtime.
- `src/client/ui/` holds the Vue 3 and Tailwind CSS v4 interface with semantic theme tokens and self-hosted fonts.

Read [GLOSSARY.md](GLOSSARY.md) for domain terms and [docs/adr/](docs/adr/) for architecture decision records.

## Verification

```bash
pnpm check        # Types, lint, knip, format, unit coverage, Worker tests, and build
pnpm test:smoke   # Chromium end-to-end test for WebCrypto, IndexedDB, WebSocket, and CSP
pnpm build:demo   # Static in-browser demo bundle emitted to dist-demo/
```

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request.

## License

[MIT](LICENSE)
