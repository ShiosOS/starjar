# Security & Threat Model

Starjar is a self-hosted household tasks, house rules, and rewards app running on your own Cloudflare account. Privacy relies on two independent layers: **fail-closed edge authentication** (who can reach the API) and **client-side end-to-end encryption** (what the server can read).

## What Is Protected

### 1. Per-Jar Client-Side Encryption (AES-256-GCM + Entity-Bound AAD)

- Every Jar generates its own random 256-bit AES-GCM key in the browser. A member can only decrypt the Jars whose Backup Code / Pairing QR they have been given.
- Every user-entered string is encrypted on the device before leaving the browser:
  - Jar/household names, member display names, role labels, currency name/emoji, and Quick Notes presets
  - Task titles, descriptions, check-in notes, rejection feedback, and approval encouragement notes
  - House Rule titles and details
  - Make-Up task titles, details, check-in notes, and feedback notes
  - Reward titles, descriptions, redemption snapshots, and fulfillment/refund notes
  - Activity history notes
  - Shared custom theme names and theme definitions
  - Web Push notification titles and bodies
  - Encrypted offline read cache and offline mutation queue entries in IndexedDB
- Every ciphertext uses a fresh 96-bit random IV and binds **Additional Authenticated Data (AAD)**:
  - Primary Jar: `starjar:v1:<entity>:<id>:<field>`
  - Additional Jars: `starjar:v1:jar:<jarId>:<entity>:<id>:<field>`
  - Swapping an encrypted blob across Jars, records, or fields causes AES-GCM authentication to fail.
- Automated acceptance tests ([`zero-knowledge.spec.ts`](tests/acceptance/worker/zero-knowledge.spec.ts)) assert that zero plaintext canaries appear in HTTP request/response bodies, WebSocket broadcasts, or Durable Object SQLite rows.

### 2. Recovery Keys & Device Pairing

- Per-Jar 256-bit keys are stored locally in IndexedDB and never transmitted to the server.
- Pairing another device or Jar member uses a QR code or typed Backup Code encoded in Base32 with a CRC-16 checksum (`starjar:v1:...`) to catch typos before decryption.
- The server stores only a truncated SHA-256 `keyFingerprint` per Jar so a pairing device can verify it entered the right key.

### 3. Fail-Closed Edge Authentication & In-App Member Allowlist

- `wrangler.jsonc` sets `"workers_dev": false` so the Worker is only reachable on your custom domain behind Cloudflare Access.
- Every `/api/*` route verifies the `Cf-Access-Jwt-Assertion` RS256 JWT signature against your Cloudflare Access team's JWKS, validates `aud`, `iss`, and expiration, and checks the verified email against the active in-app `members` allowlist in Durable Object SQLite (bootstrapped from `ADMIN_EMAIL`, or legacy `MEMBER_A_EMAIL`/`MEMBER_B_EMAIL`).
- Missing, expired, misconfigured, uninvited, or revoked requests fail closed with `404 Not Found`.
- Jar endpoints and WebSocket/push broadcasts enforce Jar membership and role governance (Owner, Co-Organizer, Earner).
- `DEV_AUTH_BYPASS` is strictly ignored unless explicitly set to `"true"` (local `.dev.vars` only).

### 4. Encrypted Web Push & On-Device Privacy Controls

- Push payloads are encrypted with the Jar's key on the sending device and decrypted inside `public/sw.js` on the receiving device. Push relays (Apple APNs / Google FCM) and Cloudflare see only ciphertext.
- Each device can independently configure **Discreet Mode** (neutral lock-screen cover title/body), **per-Jar push mute**, **server-side quiet hours**, and an **on-device 4-digit PBKDF2 PIN + background blur** lock.

### 5. Strict HTTP Security Headers & Zero Third-Party Requests

- Every Worker and static asset response sets strict `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; object-src 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and `Permissions-Policy`.
- All typography (`Plus Jakarta Sans`, `Quicksand`, `Fraunces`) is self-hosted in the app bundle so the browser makes zero requests to external CDNs.

## Honest Limitations (What the Server Can See)

End-to-end encryption hides _what_ your tasks, rules, rewards, themes, and notes say—not _that_ you used the app. The Cloudflare Worker and Durable Object SQLite database still see:

- **Numeric point math**: Jar balances, task point values, reward costs, stock counts, cooldown hours, and ledger deltas. Keeping numbers unencrypted lets the Durable Object enforce balance checks, stock limits, and idempotency atomically without trusting the client.
- **Structural metadata**: member emails/IDs, Jar memberships and roles, timestamps, recurrence schedules, streak counts, pause state, push quiet-hour windows, task/redemption/make-up statuses, reaction emojis, and entity IDs.
- **Network metadata**: IP addresses and request timing visible to Cloudflare at the edge.
- **Compromised client device**: If an attacker has unlocked access to a paired device (or steals a Backup Code), they can decrypt that Jar's data. Use your device passcode, enable Starjar's on-device PIN lock if needed, and store Backup Codes in a password manager.

## Reporting a Vulnerability

If you discover a security issue, please open a private [GitHub Security Advisory](https://github.com/ShiosOS/starjar/security/advisories/new) rather than filing a public issue with exploit details.
