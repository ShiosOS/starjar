# Security & Threat Model

Starjar is built for a single two-person household running on their own Cloudflare account. Privacy relies on two independent layers: **edge authentication** (who can reach the API) and **client-side encryption** (what the server can read).

## What Is Protected

### 1. Client-Side Encryption (AES-256-GCM + Entity-Bound AAD)

- Every user-entered string is encrypted in the browser with a random 256-bit household key before it leaves the device:
  - Household names, role labels, currency name/emoji, and Quick Notes presets
  - Task titles, descriptions, check-in notes, rejection feedback, and approval encouragement notes
  - House Rule titles and details
  - Make-Up task titles, details, check-in notes, and feedback notes
  - Reward titles, descriptions, redemption snapshots, and fulfillment/refund notes
  - Activity history notes
  - Web Push notification titles and bodies
- Every ciphertext uses a fresh 96-bit random IV and binds **Additional Authenticated Data (AAD)** in the format `starjar:v1:<entity>:<id>:<field>`. Swapping an encrypted blob from one record or field to another causes decryption to fail.
- Automated acceptance tests ([`zero-knowledge.spec.ts`](tests/acceptance/worker/zero-knowledge.spec.ts)) assert that zero plaintext canaries appear in HTTP request/response bodies, WebSocket broadcasts, or Durable Object SQLite rows.

### 2. Recovery Key & Device Pairing

- The 256-bit household key is stored locally in IndexedDB and never sent to the server.
- Pairing a second phone uses a QR code or typed Backup Code encoded in Base32 with a CRC-16 checksum to catch typos before attempting decryption.
- The server only stores a 32-character truncated SHA-256 `keyFingerprint` so a new device can verify it entered the right key.

### 3. Fail-Closed Edge Authentication

- `wrangler.jsonc` sets `"workers_dev": false` so the Worker is only reachable on your custom domain behind Cloudflare Access.
- Every `/api/*` route verifies the `Cf-Access-Jwt-Assertion` JWT signature against your Cloudflare Access team's JWKS, validates `aud`, and matches the email against `MEMBER_A_EMAIL` or `MEMBER_B_EMAIL`.
- Missing, expired, misconfigured, or unrecognized requests fail closed with `404 Not Found`.
- `DEV_AUTH_BYPASS` is strictly ignored unless explicitly set to `"true"` (local `.dev.vars` only).

### 4. Encrypted Web Push & Per-Device Discreet Mode

- Push payloads are encrypted with the household key on the sending phone and decrypted inside `public/sw.js` on the receiving phone. Push relays (Apple APNs / Google FCM) and Cloudflare see only ciphertext.
- Each phone can independently enable **Discreet Mode** (showing a neutral cover title/body on lock screens) and an **on-device 4-digit PBKDF2 PIN + background blur** lock.

### 5. HTTP Security Headers

- Every Worker and static asset response sets strict `Content-Security-Policy` (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and `Permissions-Policy`.

## Honest Limitations (What the Server Can See)

End-to-end encryption hides _what_ your tasks, rules, rewards, and notes say—not _that_ you used the app. The Cloudflare Worker and Durable Object SQLite database still see:

- **Numeric point math**: current balance, task point values, reward costs, stock counts, cooldown hours, and ledger deltas. Keeping numbers unencrypted lets the Durable Object enforce balance checks, stock limits, and idempotency atomically without trusting the client.
- **Structural metadata**: timestamps, recurrence schedules, streak counts, task/redemption/make-up statuses, entity IDs, and which slot (`member_a` or `member_b`) made a request.
- **Network metadata**: IP addresses and request timing visible to Cloudflare at the edge.
- **Compromised client device**: If an attacker has unlocked access to a paired phone (or steals the printed Backup Code), they can decrypt household data. Use your device passcode, enable Starjar's on-device PIN lock if needed, and store the Backup Code in a password manager.

## Reporting a Vulnerability

If you discover a security issue, please open a private security advisory on GitHub rather than filing a public issue with exploit details.
