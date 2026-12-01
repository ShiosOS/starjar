# Starjar — Domain Glossary

Shared domain terms used across `src/shared/domain/`, `src/server/`, `src/client/`, and tests.

- **Household**: Single two-person aggregate holding `assignerSlot`, integer `balance`, `keyFingerprint`, encrypted `HouseholdProfile`, IANA `timezone`, and monotonically increasing `version`.
- **Member Slot (`member_a` | `member_b`)**: Fixed identity mapped from Cloudflare Access emails (or `X-Dev-Member` in local dev). Never changes on role swap.
- **Assigner (Organizer)**: Member slot matching `household.assignerSlot`. Can adjust points, swap roles, manage tasks/rules/make-ups/rewards, approve/reject tasks, sign off make-ups, fulfill/refund redemptions, and edit household labels.
- **Earner**: Member slot complementary to `assignerSlot` (`otherMemberSlot(assignerSlot)`). Can complete tasks, mark make-ups done, view house rules, and redeem rewards.
- **Household Profile**: Encrypted display labels (`memberAName`, `memberBName`, `assignerRoleLabel`, `earnerRoleLabel`, `currencyName`, `currencyEmoji`) plus customizable `quickNotes` presets.
- **Backup Code / Pairing QR**: 256-bit AES-GCM household key encoded as Base32 with a CRC-16 checksum (`starjar:v1:...`). Checked locally against `household.keyFingerprint`; never sent to the server.
- **Cipher Envelope**: AES-256-GCM ciphertext (`{ v: 1, iv, ct }`) authenticated with entity/id/field AAD (`AadContext`).
- **Activity Entry**: Append-only, monotonically sequenced (`seq`) ledger record for every point delta, role swap, or cleared make-up (`bonus_awarded`, `points_deducted`, `quest_completed`, `quest_approved`, `reward_redeemed`, `reward_refunded`, `role_swapped`, `balance_reset`, `makeup_cleared`).
- **Role Swap**: Atomic command transferring `assignerSlot` to the other member, optionally resetting `balance` to `0` (`balanceMode: "reset" | "keep"`).
- **Quest (Task)**: Assigner-defined task with positive integer `points`, `requiresApproval`, `RecurrenceSchedule` (`none`, `daily`, `weekdays`, `weekly`, `interval`), `currentCycleKey`, `streakCount`, and optional encrypted check-in, rejection, and approval notes.
- **House Rule**: Ordered encrypted household expectation (`title`, `detail`) with optional default bonus and deduction amounts for quick Organizer recording.
- **Make-Up**: Encrypted follow-up task pinned at the top of Tasks when active (`open` → `pending_signoff` → `cleared`). Restores `0` points by default (or a configured positive debt-relief amount) once signed off by the Assigner.
- **Reward / Redemption**: Assigner-defined catalog item with positive integer `cost`, optional `stockRemaining`, and optional `cooldownHours`. Redeeming atomically deducts `cost` (requires `balance >= cost`) and creates a `pending` Redemption for Assigner fulfillment or refund.
- **Discreet Mode**: Per-device, client-only notification setting stored in IndexedDB so `public/sw.js` shows a neutral cover title/body on lock screens.
- **Privacy Lock**: Per-device, client-only 4-digit PBKDF2 PIN and/or background-blur shield stored locally; never synced.
- **Idempotency Key**: Client-generated UUID sent via `Idempotency-Key` on state-changing mutations so retries replay the cached response without double-applying ledger entries or WebSocket broadcasts.
