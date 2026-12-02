# Changelog

## 1.0.0 — 2026-12-02

Initial public release of **Starjar**.

### Highlights

- **Multi-Jar Architecture & In-App Member Invites**: Run multiple isolated Jars (for kids, partners, or roommates) on one `$0/month` Cloudflare Worker + SQLite Durable Object, with per-Jar 256-bit AES-GCM keys, Jar Switcher drawer, Copy-from-Jar setup cloning, Owner/Co-Organizer governance, and zero-maintenance Cloudflare Access backed by an in-app member allowlist (`ADMIN_EMAIL`, with seamless legacy `MEMBER_A_EMAIL`/`MEMBER_B_EMAIL` auto-bootstrap).
- **Zero-Knowledge End-to-End Encryption**: AES-256-GCM encryption in the browser with entity- and Jar-bound AAD (`starjar:v1:...`), Base32 + CRC-16 Backup Codes, QR code pairing, per-Jar WebSocket Hibernation live sync, and automated zero-knowledge leak guard tests.
- **Tasks, Approvals & Streaks**: One-off and recurring tasks (daily, weekdays, weekly, custom intervals), streak tracking with Vacation Streak Pause, optional Organizer approval, 1-tap instant approval, optional encrypted encouragement notes on approval, and send-back feedback notes.
- **Points, Quick Notes, Undo & Role Swap**: Positive/negative balance ledger, customizable 1-tap Quick Notes presets, 1-tap Undo reversals, history emoji reactions, local weekly recap summaries, idempotent mutations, and atomic Organizer/Earner role swaps (keep or reset balance).
- **House Rules & Make-Up Tasks**: Calm read-only House Rules view for the Earner, quick Bonus/Slip actions for the Organizer, and pinned Make-Up follow-up tasks (0 points by default or optional debt-relief restoration on Organizer sign-off).
- **Rewards Shop & Pinned Goal**: Encrypted rewards catalog with stock limits, cooldowns, Organizer fulfillment/refund queue, and a pinned Starjar goal progress bar.
- **View as Earner Preview Mode**: Read-only Organizer preview mode in Settings to inspect the exact Earner experience across every tab with controller-level mutation guards and an unmistakable exit banner.
- **Modular Theme Engine & Custom Theme Library**: Redesigned **Minimal**, **Warm**, and **Lottie** (BJD Fawn) Light & Dark themes with bespoke Starjar illustrations, a guided + advanced Custom Theme Editor, encrypted household shared theme library, self-hosted fonts (`Plus Jakarta Sans`, `Quicksand`, `Fraunces`), and `prefers-color-scheme` / `prefers-reduced-motion` support.
- **Offline-First PWA & Privacy Controls**: Installable iOS/Android PWA with optimistic UI updates, encrypted IndexedDB offline read cache and offline write queue, Settings Diagnostics sheet, Jar-scoped encrypted Web Push with per-Jar mute, server-side quiet hours, per-device Discreet Mode, on-device PBKDF2 PIN + background blur lock, local JSON export, and waiting Service Worker update prompts.
- **Production Hardening & Self-Hosting**: Strict `'self'` Content-Security-Policy (zero third-party network requests), versioned `schema_migrations` SQLite migrations (v1–v7), fail-closed Cloudflare Access RS256 JWT verification, interactive `pnpm setup` wizard, and Playwright browser smoke CI.
