# Starjar

[![CI](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShiosOS/starjar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

Private, self-hosted household tasks, house rules, and rewards PWA for families, partners, and roommates. Supports **multiple isolated Jars** and **in-app member invites** for **$0/month** on a single Cloudflare Worker + SQLite Durable Object, with **per-Jar end-to-end client-side encryption** for every title, note, rule, theme, and notification.

## Screenshots

|                 Minimal Light · Tasks & Pinned Goal                 |                   Lottie Dark · BJD Fawn Theme                    |                      Warm Light · Rewards Shop                      |                     Minimal Dark · Multi-Jar Switcher                     |
| :-----------------------------------------------------------------: | :---------------------------------------------------------------: | :-----------------------------------------------------------------: | :-----------------------------------------------------------------------: |
| ![Starjar Minimal Light Tasks](docs/screenshots/01_tasks_light.png) | ![Starjar Lottie Dark Theme](docs/screenshots/02_lottie_dark.png) | ![Starjar Warm Light Rewards](docs/screenshots/03_rewards_warm.png) | ![Starjar Multi-Jar Switcher](docs/screenshots/04_multi_jar_switcher.png) |

## What It Does

- **Multi-Jar & Governance**: Run separate Jars (one per child, a chores Jar, or a partner Jar) on one deployment—each with its own 256-bit encryption key, Jar Switcher drawer, Copy-from-Jar setup cloning, Owner/Co-Organizer governance, and in-app member invites (no Cloudflare Access edits needed).
- **Tasks, Approvals & Streaks**: One-off or recurring chores (daily, specific weekdays, weekly, or every N days), streak tracking with Vacation Streak Pause, optional Organizer approval, 1-tap instant approval, optional encouraging notes, and send-back feedback.
- **Points, Quick Notes, Undo & Role Swap**: Positive or negative balance ledger, customizable 1-tap Quick Notes presets (`+5 Helped with dinner`, `-5 Forgot chore`), 1-tap Undo reversals, history emoji reactions, local weekly recap summaries, and atomic Organizer/Earner role swaps (keep or reset balance).
- **House Rules & Make-Ups**: Calm read-only House Rules list for the Earner, quick Bonus/Slip actions for the Organizer, and pinned Make-Up follow-up tasks (0 points by default, or optional debt-relief restoration on sign-off).
- **Rewards Shop & Pinned Goal**: Custom rewards with stock limits, cooldowns, an Organizer fulfillment/refund queue, and a pinned Starjar goal progress bar on Tasks.
- **View as Earner Preview**: Organizers can switch into a read-only preview of the exact Earner experience across every tab without modifying real data.
- **Modular Themes & Custom Theme Library**: Three redesigned built-in themes (**Minimal**, **Warm**, and **Lottie** in Light & Dark) with bespoke Starjar illustrations, a guided + advanced Custom Theme Editor, encrypted Jar-shared custom themes, and self-hosted typography (`Plus Jakarta Sans`, `Quicksand`, `Fraunces`).
- **Offline-First & Privacy First**: Every user-entered string is AES-256-GCM encrypted in the browser with entity- and Jar-bound AAD before leaving the device. Devices pair via QR code or Base32 + CRC-16 Backup Code. Includes optimistic updates, encrypted IndexedDB offline read cache and write queue, Settings diagnostics, Jar-scoped encrypted Web Push with per-Jar mute, quiet hours, Discreet Mode, an on-device PBKDF2 PIN + background blur lock, and local JSON export.

## Architecture

```mermaid
flowchart LR
  Devices["Member Devices\n(Vue 3 PWA · WebCrypto · IndexedDB)"]
  Access["Cloudflare Access\n(Zero Trust Email OTP JWT)"]
  Worker["Cloudflare Worker\n(Hono + Valibot + Strict CSP)"]
  DO["HouseholdDurableObject\n(Multi-Jar SQLite · WS Hibernation)"]

  Devices <-->|HTTPS + WS\nPer-Jar Ciphertext + Point Math| Access
  Access <--> Worker
  Worker <--> DO
```

Code is split strictly by runtime boundary (enforced by ESLint and separate `tsconfig.*.json` builds):

- `src/shared/domain/` — Pure, deterministic TypeScript entities and value objects (zero I/O, zero ambient clock or randomness).
- `src/shared/contracts/` — Single-source-of-truth Valibot wire schemas shared by Worker request validation and browser response parsing.
- `src/server/` — Cloudflare Worker (`worker.ts`), SQLite Durable Object (`household-do.ts`, `sqlite-household-repository.ts` with versioned `schema_migrations` v1–v7), and server use cases (`use-cases/`).
- `src/client/application/` — Framework-free TypeScript `AppController` (`app-controller.ts`) that owns per-Jar keys, sync, optimistic updates, offline queue replay, and read-only preview guards (tested headlessly in Node).
- `src/client/adapters/` — Browser I/O adapters (HTTP client, WebCrypto, IndexedDB, WebSocket live sync, Web Push, QR scanner/generator).
- `src/client/ui/` — Mobile-first Vue 3 + Tailwind CSS v4 PWA styled with semantic theme tokens and self-hosted fonts (zero third-party network requests).

See [`SECURITY.md`](SECURITY.md) for the full threat model and honest limitations, [`GLOSSARY.md`](GLOSSARY.md) for domain terms, and [`docs/adr/`](docs/adr/) for short plain-English architecture decisions.

## 10-Second Local Walkthrough

Try both members locally in two browser tabs without a Cloudflare account:

```bash
pnpm install
cp .dev.vars.example .dev.vars   # enables DEV_AUTH_BYPASS=true locally
pnpm dev
```

1. Open `http://localhost:5173` in **Tab 1** (Member A). Pick a preset (e.g. **Parent & Kid** or **Partners**), tap **Start Household**, and copy the **Backup Code**.
2. Open `http://localhost:5173` in **Tab 2**, switch the top dev bar to **Member B**, and paste the Backup Code to pair.
3. Add a task, pin a reward goal, switch themes, or create a second Jar in Tab 1—Tab 2 decrypts and updates live over WebSocket.

## Self-Hosting ($0/month on Cloudflare)

Run the interactive setup wizard after authenticating Wrangler (`pnpm wrangler login`) and creating your zero-maintenance Cloudflare Access application:

```bash
pnpm setup
```

`pnpm setup` writes a gitignored `wrangler.local.jsonc` (so `git pull` updates never conflict), generates VAPID push keys, builds, deploys, and uploads all 6 Cloudflare Worker secrets (`ADMIN_EMAIL`, `CF_ACCESS_AUD`, `CF_ACCESS_TEAM_DOMAIN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). Invite additional family members and create Jars directly in-app. See [`docs/DEPLOY.md`](docs/DEPLOY.md) for step-by-step instructions.

## Verification

```bash
pnpm check        # cf-typegen, typecheck, lint, knip deadcode, format, coverage >=80%, Worker DO tests, build
pnpm test:smoke   # real Chromium smoke test (WebCrypto + IndexedDB + WebSocket + strict CSP)
```

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md) for local setup, architecture boundaries, and PR verification steps.

## License

[MIT](LICENSE)
