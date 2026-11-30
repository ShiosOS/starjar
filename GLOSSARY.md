# Our Points — Domain Glossary

Canonical ubiquitous language used across `src/shared/domain/`, `src/server/`, `src/client/`, and tests.

- **Household**: The single two-person aggregate root owning the current `assignerSlot`, integer `balance`, `keyFingerprint`, encrypted `HouseholdProfile`, IANA `timezone`, and monotonically increasing `version`.
- **Partner Slot (`partner_a` | `partner_b`)**: Stable cryptographic/auth identity mapped from Cloudflare Access emails (or `X-Dev-Partner` in local dev). Never changes on role swap.
- **Assigner**: The partner slot currently matching `household.assignerSlot`. Authorized to adjust points, swap roles, manage quests/rewards, approve/reject quest submissions, fulfill/refund redemptions, and edit encrypted household labels.
- **Earner**: The partner slot complementary to `assignerSlot` (`otherPartnerSlot(assignerSlot)`). Authorized to complete quests and redeem rewards.
- **Household Profile**: E2EE-encrypted display customization (`partnerAName`, `partnerBName`, `assignerRoleLabel`, `earnerRoleLabel`, `currencyName`, `currencyEmoji`). Stored strictly as an opaque `CipherEnvelope` on the server.
- **Recovery Key / Pairing QR**: 256-bit household AES-GCM symmetric key encoded as Base32 with CRC-16 checksum (`our-points:v1:...`). Verified against `household.keyFingerprint` (truncated SHA-256 hex) on pairing; never sent to the server.
- **Cipher Envelope**: Authenticated AES-256-GCM ciphertext payload (`{ v: 1, iv, ct }`) bound to entity/id/field Additional Authenticated Data (`AadContext`).
- **Activity Entry**: Append-only, monotonically sequenced (`seq`) ledger record capturing every balance delta or role swap (`bonus_awarded`, `points_deducted`, `quest_completed`, `quest_approved`, `reward_redeemed`, `reward_refunded`, `balance_reset`, `role_swap`).
- **Role Swap**: Atomic command transferring `assignerSlot` to the other partner, optionally resetting `balance` to `0` (`balanceMode: "reset" | "keep"`) and emitting up to two ledger entries (`balance_reset`, `role_swap`).
- **Quest**: Assigner-defined task with positive integer `points`, `requiresApproval` flag, `RecurrenceSchedule` (`none`, `daily`, `weekdays`, `weekly`, `interval`), `currentCycleKey`, and `streakCount`.
- **Reward / Redemption**: Assigner-defined catalog item with positive integer `cost`, optional `stockRemaining`, and optional `cooldownHours`. Redeeming atomically deducts `cost` (requires `balance >= cost`; manual deductions may still take balance negative), snapshots encrypted reward details into a `pending` Redemption, and queues Assigner fulfillment or refund.
- **Discreet Mode**: Per-device, client-only notification preference stored in IndexedDB so the Service Worker substitutes a neutral cover title/body on lock screens without affecting the other partner's device.
- **Privacy Lock**: Per-device, client-only 4-digit PBKDF2 PIN and/or background-blur shield stored locally; never synced to the server.
- **Idempotency Key**: Client-generated UUID sent via `Idempotency-Key` header on state-changing mutations so network retries return the exact cached response without duplicating ledger entries or WebSocket broadcasts.
