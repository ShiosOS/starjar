# ADR-0002: Client-side encryption, field tagging, and unencrypted point math

- **Status**: Accepted (extended by [ADR-0004](0004-multi-jar-and-in-app-member-invites.md) for per-Jar keys and `starjar:v1:jar:<jarId>:...` AAD)
- **Date**: 2026-11-30

## Context

Household tasks, rules, rewards, and notes are personal. Storing them as plain text in a hosted database means any accidental leak, misconfigured dashboard, or server compromise exposes private family life. At the same time, the server still needs to enforce real business rules, like preventing double-spending a reward or applying a retried bonus twice.

## Decision

1. **Encrypt all human-readable text on the device before sending it**:
   - The first phone creates a random 256-bit AES-GCM key and keeps it in local IndexedDB.
   - Every title, description, note, household label, and push notification body is encrypted with a fresh random 96-bit IV before leaving the browser.
   - To pair the second phone, the key is shown as a QR code or typed Backup Code (Base32 with a CRC-16 checksum to catch typos). The server only stores a short SHA-256 fingerprint so the second phone can confirm the key matches before trying to decrypt.

2. **Bind every ciphertext to its exact record and field (AAD)**:
   - Each encryption call passes Additional Authenticated Data in the form `starjar:v1:<entity>:<id>:<field>` (for example, `starjar:v1:quest:q-42:approval_note`).
   - Because AES-GCM authenticates this tag along with the ciphertext, nobody (not even a malicious server) can copy an encrypted note from one task or field into another without decryption failing immediately.

3. **Keep point numbers and state machine fields unencrypted**:
   - Integer balances, point values, reward costs, stock counts, cooldowns, statuses, and timestamps stay plaintext in SQLite.
   - This lets the server enforce invariants atomically: rejecting a redemption when `balance < cost`, decrementing stock once under concurrent requests, and replaying idempotent retries safely.

## Trade-offs

- **What we gain**: Zero-knowledge storage for every personal string without losing atomic server-side accounting or needing complex homomorphic crypto.
- **What we accept**: The server can see _how many_ points moved and _when_, just not _why_ or _what_ the task, rule, or reward was called. And because the server never holds the key, losing both phones _and_ the Backup Code means encrypted text cannot be recovered.
