# Changelog

## 1.0.0 — 2026-11-30

Initial public release of **Starjar**.

### Features

- **End-to-End Encrypted Household Sync**: AES-256-GCM encryption with entity-bound AAD, Base32 + CRC-16 Backup Codes, QR code pairing, real-time WebSocket Hibernation sync, and encrypted IndexedDB offline cache.
- **Tasks & Approvals**: One-off and recurring tasks (daily, weekdays, weekly, custom intervals), streak tracking, optional Organizer approval, 1-tap instant approval, optional encrypted encouragement notes on approval, and send-back feedback notes.
- **Points, Quick Notes & Role Swap**: Positive/negative balance ledger, customizable 1-tap Quick Notes presets inside Bonus / Deduct, idempotent mutations, and atomic Organizer/Earner role swaps (keep or reset balance).
- **House Rules & Make-Up Tasks**: Calm read-only House Rules view for the Earner, quick Bonus/Slip actions for the Organizer, and pinned Make-Up follow-up tasks (0 points by default or optional debt-relief points restored on Organizer sign-off).
- **Rewards Shop**: Encrypted rewards catalog with stock limits, cooldowns, and Organizer fulfillment/refund queue.
- **Mobile PWA & Privacy Controls**: Installable iOS/Android PWA with custom Starjar icons, warm stone light & warm charcoal dark themes (plus Warm Playful preset), `prefers-color-scheme` and `prefers-reduced-motion` support, encrypted Web Push notifications with per-device Discreet Mode, on-device PBKDF2 PIN + background blur lock, local JSON data export, and waiting Service Worker update prompt.
- **Production Hardening & Self-Hosting**: Strict CSP and security headers, versioned `schema_migrations` SQLite migrations, fail-closed Cloudflare Access JWT verification, and interactive `pnpm setup` wizard.
