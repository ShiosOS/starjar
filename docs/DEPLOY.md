# Deploying Our Points ($0/month on Cloudflare)

**Our Points** runs as a single Cloudflare Workers deployment with SQLite-backed Durable Objects, WebSocket Hibernation, Cloudflare Access Zero Trust authentication, and locally decrypted Web Push notifications — completely free on Cloudflare's Free plan for a two-person household.

---

## Prerequisites

1. A free [Cloudflare](https://dash.cloudflare.com/) account.
2. A custom domain managed by Cloudflare DNS (e.g. `points.yourdomain.com`).
3. Node.js 22+ and `pnpm` installed locally (`pnpm install`).
4. Authenticated Wrangler CLI:
   ```bash
   pnpm wrangler login
   ```

---

## 1. Bind Your Custom Domain (`workers_dev = false`)

`wrangler.jsonc` intentionally sets `"workers_dev": false` so the Worker is never exposed on an unprotected `*.workers.dev` URL. Add a `routes` entry to `wrangler.jsonc` pointing to your custom domain:

```jsonc
{
  "routes": [
    {
      "pattern": "points.yourdomain.com",
      "custom_domain": true,
    },
  ],
}
```

---

## 2. Configure Cloudflare Access (Zero Trust 2-Email Allowlist)

1. Open **Cloudflare Dashboard → Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. Set:
   - **Application name**: `Our Points`
   - **Subdomain / Domain**: `points.yourdomain.com`
   - **Session duration**: `1 month` (recommended for smooth iOS/Android Home Screen PWA usage)
3. Add a single **Allow** policy restricting access to **Emails** containing ONLY your two email addresses:
   - Partner A's email
   - Partner B's email
4. Copy two values from the saved application:
   - **Application Audience (AUD) Tag** → `CF_ACCESS_AUD`
   - **Team Domain** (e.g. `yourteam.cloudflareaccess.com`) → `ACCESS_TEAM_DOMAIN`

> **Fail-Closed Security**: Every `/api/*` request cryptographically verifies the `Cf-Access-Jwt-Assertion` JWT against your team's JWKS, checks `aud`, and maps the verified email to `partner_a` or `partner_b`. Any unauthorized or misconfigured request returns `404 Not Found`.

---

## 3. Generate VAPID Keys for Encrypted Web Push

Run the included zero-dependency RFC 8292 P-256 generator:

```bash
pnpm vapid:generate
```

Keep the generated `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` handy for the next step. (Push payloads are AES-256-GCM encrypted on the sending phone and decrypted locally by the receiving phone's Service Worker; neither Cloudflare nor Apple/Google sees your notification text.)

---

## 4. Set Production Wrangler Secrets

Configure all 7 secrets in Cloudflare Workers:

```bash
pnpm wrangler secret put PARTNER_A_EMAIL
pnpm wrangler secret put PARTNER_B_EMAIL
pnpm wrangler secret put CF_ACCESS_AUD
pnpm wrangler secret put ACCESS_TEAM_DOMAIN
pnpm wrangler secret put VAPID_PUBLIC_KEY
pnpm wrangler secret put VAPID_PRIVATE_KEY
pnpm wrangler secret put VAPID_SUBJECT
```

For `VAPID_SUBJECT`, use a `mailto:` or `https:` contact URI such as `mailto:you@yourdomain.com`.

> **Never set `DEV_AUTH_BYPASS`** in production. It is only intended for local `.dev.vars` development and is ignored unless explicitly set to `"true"`.

---

## 5. Deploy in One Command

Verify tests and build, then deploy:

```bash
pnpm check
pnpm deploy
```

Wrangler builds the Vue 3 PWA assets + Worker bundle and deploys the `HouseholdDurableObject` SQLite migration automatically.

---

## 6. Install & Pair Both Phones (iOS & Android)

1. **Partner A**:
   - Open `https://points.yourdomain.com` in Safari (iOS) or Chrome (Android).
   - Sign in with your Cloudflare Access email OTP.
   - **iOS**: Tap **Share → Add to Home Screen**, then open **Our Points** from your Home Screen (required by iOS for Web Push and persistent IndexedDB).
   - **Android**: Tap **Install App** when prompted (or Chrome menu → **Add to Home screen**).
   - Complete onboarding to generate your 256-bit household encryption key, save your **Recovery Key** in a password manager, and keep the **Pairing QR Code** open.
2. **Partner B**:
   - Install the PWA on your phone and sign in with your Cloudflare Access email OTP.
   - Tap **Scan Pairing QR Code** (or paste the Recovery Key) to pair your device and verify the key fingerprint.
3. **Optional Privacy & Personalization (Per Device)**:
   - Open **Settings → Encrypted Notifications** and tap **Enable Notifications** (and optionally toggle **Discreet Lock-Screen Mode** with custom cover text).
   - Open **Settings → Appearance** to choose **Warm Playful** or **Minimal Neutral** and **Dark** or **Light** mode.
   - Open **Settings → On-Device Privacy Lock** to enable automatic background-blur and/or a salted 4-digit on-device PIN.
