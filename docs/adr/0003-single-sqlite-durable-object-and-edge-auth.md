# ADR-0003: Single SQLite Durable Object and edge auth instead of Postgres + auth server

- **Status**: Accepted (extended by [ADR-0004](0004-multi-jar-and-in-app-member-invites.md) for Multi-Jar scoping and in-app member allowlists)
- **Date**: 2026-11-30

## Context

Self-hosting a tiny household app usually turns into maintaining four separate moving parts: a web server, a Postgres database, a Redis pub/sub layer for live sync, and an authentication/session system. That costs monthly hosting fees and creates ops work for an app used by exactly two people.

## Decision

1. **One SQLite-backed Cloudflare Durable Object per deployment**:
   - The entire household lives in a single `HouseholdDurableObject` instance (`household-primary`) with embedded SQLite storage and a versioned `schema_migrations` table.
   - Because a Durable Object processes requests sequentially on one thread with local SQLite transactions, balance updates, stock decrements, role swaps, and idempotency checks are naturally serialized with no distributed locks or row-level race conditions.
   - Real-time sync between the two phones uses the same Durable Object's WebSocket Hibernation API. When a mutation commits, the Durable Object broadcasts `{ type: "state_updated", version }` to connected sockets, and sleeps at zero cost when both phones are idle.

2. **Cloudflare Access for authentication (no passwords or sessions table)**:
   - `wrangler.jsonc` disables `*.workers.dev` so traffic only enters through a custom domain protected by a 2-email Cloudflare Access policy.
   - The Worker verifies the `Cf-Access-Jwt-Assertion` JWT signature against Cloudflare's public JWKS on every `/api/*` request, maps the email to `member_a` or `member_b`, and fails closed with `404 Not Found` if anything is missing or invalid.

## Trade-offs and when you would outgrow this

- **What we gain**: `$0/month` on Cloudflare's free tier, zero external databases, zero password-reset code, sub-millisecond local SQLite reads, and single-command deploys.
- **When you would outgrow it**: If Starjar ever became a multi-tenant SaaS for thousands of households with cross-household queries or variable team sizes, you would shard one Durable Object per household ID (adding a routing registry) and replace the 2-email Access allowlist with a full user/invite system. For a private two-person household, the single-object design removes almost all operational surface area.
