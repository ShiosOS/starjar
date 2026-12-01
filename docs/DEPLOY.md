# Deploying Starjar ($0/month on Cloudflare)

Starjar deploys as one Cloudflare Worker backed by a SQLite Durable Object, WebSocket Hibernation, Cloudflare Access authentication, and locally decrypted Web Push notifications. For a two-person household it fits well inside Cloudflare's free tier.

## Prerequisites

1. A free [Cloudflare](https://dash.cloudflare.com/) account with a custom domain managed by Cloudflare DNS (e.g. `starjar.yourdomain.com`).
2. Node.js 22+ and `pnpm` (`pnpm install`).
3. Wrangler logged into your Cloudflare account:
   ```bash
   pnpm wrangler login
   ```

## 1. Create a 2-Email Cloudflare Access Policy

1. In **Cloudflare Dashboard → Zero Trust → Access → Applications**, choose **Add an application → Self-hosted**.
2. Set:
   - **Application name**: `Starjar`
   - **Subdomain / Domain**: `starjar.yourdomain.com`
   - **Session duration**: `1 month` (avoids repeated OTP prompts on Home Screen PWAs)
3. Add a single **Allow** policy with **Emails** restricted to your two household email addresses (`MEMBER_A_EMAIL` and `MEMBER_B_EMAIL`).
4. Note two values from the saved application:
   - **Application Audience (AUD) Tag** (`CF_ACCESS_AUD`)
   - **Team Domain** (`ACCESS_TEAM_DOMAIN`, e.g. `yourteam.cloudflareaccess.com`)

> Every `/api/*` request verifies the `Cf-Access-Jwt-Assertion` JWT signature against your team's JWKS and checks `aud` and email. Missing or invalid requests fail closed with `404 Not Found`.

## 2. Run the Interactive Setup Wizard (Recommended)

```bash
pnpm setup
```

`pnpm setup` asks for your custom domain, two member emails, Access AUD/team domain, and push contact URI, then:

1. Writes a gitignored `wrangler.local.jsonc` bound to your custom domain (`workers_dev: false`), so future `git pull` updates never conflict.
2. Generates RFC 8292 P-256 VAPID push keys.
3. Builds and deploys the Worker + Durable Object SQLite schema.
4. Uploads all 7 Wrangler secrets over stdin.

### Updating Later

```bash
git pull
pnpm install
pnpm build
pnpm wrangler deploy --config wrangler.local.jsonc
```

## Manual Setup (Alternative)

If you prefer configuring secrets by hand:

1. Copy `wrangler.jsonc` to `wrangler.local.jsonc`, add `"directory": "./dist/client"` inside `"assets"`, and add your custom domain route:
   ```jsonc
   "routes": [{ "pattern": "starjar.yourdomain.com", "custom_domain": true }]
   ```
2. Generate VAPID keys (`pnpm vapid:generate`).
3. Upload secrets with `--config wrangler.local.jsonc`:
   ```bash
   for secret in MEMBER_A_EMAIL MEMBER_B_EMAIL CF_ACCESS_AUD ACCESS_TEAM_DOMAIN VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT; do
     pnpm wrangler secret put "$secret" --config wrangler.local.jsonc
   done
   ```
4. Build and deploy:
   ```bash
   pnpm check
   pnpm wrangler deploy --config wrangler.local.jsonc
   ```

> Never set `DEV_AUTH_BYPASS` in production. It is only for local `.dev.vars` development and is ignored unless explicitly `"true"`.

## 3. Install & Pair Both Phones

1. **Member A**: Open `https://starjar.yourdomain.com`, sign in via Cloudflare Access email OTP, add Starjar to your Home Screen (required on iOS for Web Push and persistent IndexedDB), start the household, and save your **Backup Code** in a password manager.
2. **Member B**: Install Starjar on your Home Screen, sign in, and scan Member A's **Pairing QR** (or paste the Backup Code).
3. **Optional per-device settings**: Enable **Notifications** (with optional **Discreet Mode**), pick **Appearance** (Minimal or Warm, Light or Dark), or enable an **On-Device PIN / Background Blur** lock.
