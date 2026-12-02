# Deploying Starjar ($0/month on Cloudflare)

Starjar deploys as one Cloudflare Worker backed by a SQLite Durable Object, WebSocket Hibernation, Cloudflare Access authentication, and locally decrypted Web Push notifications. For a household or multi-Jar family setup it fits well inside Cloudflare's free tier.

## Prerequisites

1. A free [Cloudflare](https://dash.cloudflare.com/) account with a custom domain managed by Cloudflare DNS (e.g. `starjar.yourdomain.com`).
2. Node.js 22+ and `pnpm` (`pnpm install`).
3. Wrangler logged into your Cloudflare account:
   ```bash
   pnpm wrangler login
   ```

## 1. Create a Zero-Maintenance Cloudflare Access Policy

1. In **Cloudflare Dashboard → Zero Trust → Access → Applications**, choose **Add an application → Self-hosted**.
2. Set:
   - **Application name**: `Starjar`
   - **Subdomain / Domain**: `starjar.yourdomain.com`
   - **Session duration**: `1 month` (avoids repeated OTP prompts on Home Screen PWAs)
3. Add a single **Allow** policy with **Include → Everyone** using **One-time PIN** login.
   - You never have to edit Cloudflare Access again when inviting family members or friends. Starjar verifies the signed `Cf-Access-Jwt-Assertion` JWT and checks the verified email against the encrypted instance's in-app member allowlist (`members` table in Durable Object SQLite). Uninvited or revoked emails fail closed with `404 Not Found`.
4. Note two values from the saved application:
   - **Application Audience (AUD) Tag** (`CF_ACCESS_AUD`)
   - **Team Domain** (`CF_ACCESS_TEAM_DOMAIN`, e.g. `yourteam.cloudflareaccess.com`)

> Every `/api/*` request verifies the `Cf-Access-Jwt-Assertion` RS256 JWT signature against your team's JWKS and checks `aud`, `iss`, expiration, and active membership in Durable Object SQLite. Missing, invalid, uninvited, or revoked requests fail closed with `404 Not Found`.

## 2. Run the Interactive Setup Wizard (Recommended)

```bash
pnpm setup
```

`pnpm setup` asks for your custom domain, your initial admin email (`ADMIN_EMAIL`), Access AUD/team domain, and push contact URI, then:

1. Writes a gitignored `wrangler.local.jsonc` bound to your custom domain (`workers_dev: false`), so future `git pull` updates never conflict.
2. Generates RFC 8292 P-256 VAPID push keys.
3. Builds and deploys the Worker + Durable Object SQLite schema.
4. Uploads all 6 Wrangler secrets over stdin (`ADMIN_EMAIL`, `CF_ACCESS_AUD`, `CF_ACCESS_TEAM_DOMAIN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).

Once deployed, sign in as `ADMIN_EMAIL` and invite additional members or create Jars directly in-app (`/api/members` and `/api/jars`). Existing two-person deployments configured with `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` continue working seamlessly and auto-bootstrap on upgrade.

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
   for secret in ADMIN_EMAIL CF_ACCESS_AUD CF_ACCESS_TEAM_DOMAIN VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT; do
     pnpm wrangler secret put "$secret" --config wrangler.local.jsonc
   done
   ```
   _(Backwards-compatible legacy setup: `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` remain supported if you already configured them.)_
4. Build and deploy:
   ```bash
   pnpm check
   pnpm wrangler deploy --config wrangler.local.jsonc
   ```

> Never set `DEV_AUTH_BYPASS` in production. It is only for local `.dev.vars` development and is ignored unless explicitly `"true"`.

## 3. Install, Invite Members, & Pair Devices

1. **Admin**: Open `https://starjar.yourdomain.com`, sign in via Cloudflare Access email OTP, add Starjar to your Home Screen (required on iOS for Web Push and persistent IndexedDB), create your first Jar, and save your **Backup Code** in a password manager.
2. **Invited Members**: Invite family members or partners in-app (no Cloudflare Access edits required). They open `https://starjar.yourdomain.com`, sign in with their email OTP, and scan your **Pairing QR** (or paste the Jar's Backup Code).
3. **Optional per-device settings**: Enable **Notifications** (with optional **Discreet Mode**, **Quiet Hours**, and per-Jar mute), pick **Appearance** (Minimal, Warm, Lottie, or a custom theme in Light or Dark), or enable an **On-Device PIN / Background Blur** lock.
