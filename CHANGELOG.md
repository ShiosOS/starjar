# Changelog

## 1.0.0 (2026-12-14)

Initial public release of Starjar.

### Highlights

- **Multi-Jar isolation and in-app member invites.** Run multiple isolated Jars on one Cloudflare Worker and one SQLite Durable Object. Each Jar has its own 256-bit AES-GCM key, balance, Owner, Co-Organizers, and Earner. Copy tasks, rules, and rewards into a new Jar, and invite or revoke members in the app without editing Cloudflare Access. Legacy `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` secrets continue to auto-bootstrap on upgrade.
- **Client-side end-to-end encryption.** The browser encrypts every title, description, note, household label, custom theme, and Web Push payload with AES-256-GCM and entity- and Jar-bound AAD (`starjar:v1:...`). Pair devices with a QR code or Base32 + CRC-16 backup code, sync changes live over Jar-scoped WebSocket Hibernation, and verify zero plaintext leaks in automated acceptance tests.
- **Tasks, approvals, and streaks.** Create one-off or recurring tasks (daily, selected weekdays, weekly, or every N days). Track streaks with pause mode, require optional Organizer approval, approve in one click with an optional note, or send tasks back with feedback.
- **Points ledger and house rules.** Record bonuses, deductions, quick notes, and one-click reversals on an append-only ledger. Pair house rules with quick bonus or slip actions, history emoji reactions, local weekly recaps, and Organizer/Earner role swaps that keep or reset the balance.
- **Rewards, pinned goal, and Earner preview.** Set reward costs, stock limits, and cooldowns, manage a delivery and refund queue, and pin one reward to a progress bar. Organizers can inspect the read-only Earner view across every tab from Settings.
- **Responsive layout and theme engine.** Adaptive layout across phones, tablets, and desktop screens, with a two-column desktop workspace, horizontal navigation bar, and centered dialogs. Includes Minimal, Warm, and Lottie themes in light and dark modes, a custom theme editor with an encrypted household theme library, self-hosted Latin WOFF2 fonts, and `prefers-color-scheme` and `prefers-reduced-motion` support.
- **Offline sync and privacy controls.** Installable PWA with optimistic updates, encrypted IndexedDB read cache and write queue, Troubleshooting status sheet, Jar-scoped encrypted Web Push with per-Jar mute, server-side quiet hours, per-device discreet lock screen, on-device 4-digit PBKDF2 PIN and background blur lock, local JSON export, and Service Worker update prompts.
- **Zero-config local dev and interactive browser demo.** Run `pnpm dev` locally with automatic local dev auth (never present in production config) and explore the full interactive browser sandbox at [shiosos.github.io/starjar](https://shiosos.github.io/starjar/) (`pnpm build:demo`).
- **Hardening and self-hosting.** Strict `'self'` Content-Security-Policy with zero third-party network requests, versioned SQLite `schema_migrations` (`v1` through `v9`) with Jar-scoped composite keys, fail-closed Cloudflare Access RS256 JWT verification, interactive `pnpm setup` wizard, and Playwright browser smoke tests in CI.
