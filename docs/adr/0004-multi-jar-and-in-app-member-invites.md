# ADR-0004: Multi-Jar isolation, per-Jar E2EE keys, and in-app member invites

- **Status**: Accepted
- **Date**: 2026-12-02
- **Extends**: [ADR-0002](0002-e2ee-aad-and-zero-knowledge-storage.md), [ADR-0003](0003-single-sqlite-durable-object-and-edge-auth.md)

## Context

Starjar started as a single two-person household configured through static `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` Worker secrets (ADR-0003). Once families wanted separate jars (for example, one jar per child, a chores jar plus a savings jar, or co-parenting setups with two Organizers), the two-email model created two friction points:

1. **Operational friction**: Adding a family member meant editing Cloudflare Access policies and re-uploading Wrangler secrets.
2. **Isolation boundaries**: Sharing one encryption key across unrelated jars meant every member on the instance could decrypt every jar, and WebSocket or push updates leaked activity across jars.

## Decision

1. **Multiple Jars inside the same SQLite Durable Object (`schema_migrations` v6 through v8)**:
   - Keep the single `HouseholdDurableObject` deployment model (`$0/month`, serialized local SQLite transactions), and scope all domain tables (`quests`, `house_rules`, `makeups`, `rewards`, `redemptions`, `activity_entries`, `activity_reactions`, `custom_themes`, `idempotency_keys`, and `rate_limit_buckets`) by `jar_id` with Jar-scoped composite keys and an explicit `jars.assigner_slot` column.
   - Each Jar has one **Owner** (with optional **Co-Organizers** and an **Earner** slot), independent balance/streaks/rules/rewards, and a **Copy from another Jar** workflow for cloning setup without sharing history.

2. **One independent 256-bit AES-GCM key per Jar**:
   - Each Jar generates its own random 256-bit key stored locally in IndexedDB under `jar:<jarId>`, preserving legacy primary-jar keys without migration steps.
   - Non-primary Jars bind the Jar ID directly into Additional Authenticated Data: `starjar:v1:jar:<jarId>:<entity>:<id>:<field>`. Ciphertext cannot be replayed across Jars, records, or fields.
   - WebSocket broadcasts (`{ type: "state_updated", jarId, version }`) and encrypted Web Push notifications are routed strictly to members of that Jar, with per-Jar mute controls.

3. **Zero-maintenance Cloudflare Access plus in-app `members` allowlist**:
   - Cloudflare Access authenticates email OTP with a single `Include: Everyone` policy; you never need to edit Access policies again when inviting people.
   - `ADMIN_EMAIL` bootstraps the instance administrator. Additional members are invited, updated, or revoked in-app via `/api/members` (stored in the Durable Object's `members` table).
   - Every `/api/*` request still verifies the Cloudflare Access RS256 JWT (`aud`, `iss`, `exp`) and checks active membership in SQLite, failing closed with `404 Not Found` for uninvited or revoked emails. Legacy `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL` secrets still auto-bootstrap automatically.

## Consequences

- **Upside**: One `$0/month` Worker supports an entire family's Jars with cryptographic isolation between Jars, Co-Organizer governance, and zero Cloudflare Dashboard edits when inviting or revoking members.
- **Trade-off**: Each Jar has its own Backup Code or Pairing QR to share with members of that Jar, and all Jars on one deployment still share a single Durable Object's request serialization (which remains sub-millisecond at family scale).
