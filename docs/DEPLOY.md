# Deploying Starjar on Cloudflare

Starjar deploys as one Cloudflare Worker backed by a SQLite Durable Object, WebSocket Hibernation, Cloudflare Access authentication, and locally decrypted Web Push notifications. For a household or multi-Jar family setup, it fits inside Cloudflare's free tier.

## Prerequisites

1. A free [Cloudflare](https://dash.cloudflare.com/) account with a custom domain managed by Cloudflare DNS (for example, `starjar.yourdomain.com`).
2. Node.js 22+ and `pnpm` (`pnpm install`).
3. Wrangler logged into your Cloudflare account:
   ```bash
   pnpm wrangler login
   ```

## 1. Create a Cloudflare Access policy

1. In Cloudflare Dashboard, open **Zero Trust**, then **Access**, then **Applications**, and choose **Add an application**, then **Self-hosted**.
2. Set:
   - **Application name**: `Starjar`
   - **Subdomain / Domain**: `starjar.yourdomain.com`
   - **Session duration**: `1 month` (avoids repeated OTP prompts on Home Screen PWAs)
3. Add a single **Allow** policy with **Include** set to **Everyone** using **One-time PIN** login.
   - You do not need to edit Cloudflare Access again when inviting family members or friends. Starjar verifies the signed `Cf-Access-Jwt-Assertion` JWT and checks the verified email against the instance's in-app member allowlist (`members` table in Durable Object SQLite). Uninvited or revoked emails fail closed with `404 Not Found`.
4. Note two values from the saved application:
   - **Application Audience (AUD) Tag** (`CF_ACCESS_AUD`)
   - **Team Domain** (`CF_ACCESS_TEAM_DOMAIN`, for example `yourteam.cloudflareaccess.com`)

> Every `/api/*` request verifies the `Cf-Access-Jwt-Assertion` RS256 JWT signature against your team's JWKS and checks `aud`, `iss`, expiration, and active membership in Durable Object SQLite. Missing, invalid, uninvited, or revoked requests fail closed with `404 Not Found`.

## 2. Run the interactive setup wizard

```bash
pnpm setup
```

`pnpm setup` asks for your custom domain, initial admin email (`ADMIN_EMAIL`), Access AUD and team domain, and push contact URI, then:

1. Writes a gitignored `wrangler.local.jsonc` bound to your custom domain (`workers_dev: false`), so future `git pull` updates never conflict.
2. Generates RFC 8292 P-256 VAPID push keys.
3. Builds and deploys the Worker and Durable Object SQLite schema.
4. Uploads all six Wrangler secrets over stdin (`ADMIN_EMAIL`, `CF_ACCESS_AUD`, `CF_ACCESS_TEAM_DOMAIN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).

Once deployed, sign in as `ADMIN_EMAIL` and invite additional members or create Jars directly in the app. Existing two-person deployments configured with `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` continue to work and auto-bootstrap on upgrade.

### Updating later

```bash
git pull
pnpm install
pnpm build
pnpm wrangler deploy --config wrangler.local.jsonc
```

## Manual setup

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
   Legacy `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` secrets remain supported if you already configured them.
4. Build and deploy:
   ```bash
   pnpm check
   pnpm wrangler deploy --config wrangler.local.jsonc
   ```

> Never set `DEV_AUTH_BYPASS` in production. Vite injects `DEV_AUTH_BYPASS: "true"` only during `pnpm dev` (`vite` serve) and never writes it to `wrangler.jsonc` or production builds.

## 3. Install, invite members, and pair devices

1. **Admin.** Open `https://starjar.yourdomain.com`, sign in via Cloudflare Access email OTP, add Starjar to your Home Screen (required on iOS for Web Push and persistent IndexedDB), create your first Jar, and save your backup code in a password manager.
2. **Invited members.** Invite family members or partners in the app without editing Cloudflare Access. They open `https://starjar.yourdomain.com`, sign in with their email OTP, and scan your pairing QR code or paste the Jar's backup code.
3. **Per-device settings.** Enable **Notifications** (with optional discreet lock screen, quiet hours, and per-Jar mute), pick **Appearance** (Minimal, Warm, Lottie, or a custom theme in light or dark mode), or enable an on-device PIN and background blur lock.
