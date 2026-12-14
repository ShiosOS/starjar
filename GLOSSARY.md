# Starjar domain glossary

Shared domain terms used across `src/shared/domain/`, `src/server/`, `src/client/`, and tests.

- **Jar (Household).** Isolated tasks, rules, rewards, balance, and theme workspace inside the deployment's Durable Object. Each Jar has its own 256-bit AES-GCM key (`keyFingerprint`), integer `balance`, `assignerSlot`, encrypted `HouseholdProfile`, IANA `timezone`, optional pause and pinned-goal state, and monotonically increasing `version`.
- **Member.** Authenticated email identity stored in the Durable Object's `members` allowlist (bootstrapped from `ADMIN_EMAIL` or legacy `MEMBER_A_EMAIL` and `MEMBER_B_EMAIL`), invited and revoked in the app without editing Cloudflare Access.
- **Member Slot (`member_a` | `member_b`).** Fixed per-Jar slot identity used for ledger attribution and role swaps. Never changes when Organizer and Earner roles swap.
- **Owner / Co-Organizer (Assigner / Organizer).** Member with Organizer permissions in a Jar. Can adjust points, swap roles, manage tasks, rules, and rewards, approve or send back tasks, deliver or refund redemptions, pause streaks, share custom themes, and edit Jar labels. Jar Owners also manage Jar membership, archival, and deletion.
- **Earner.** Member complementary to `assignerSlot` (`otherMemberSlot(assignerSlot)`). Can complete tasks, view house rules, pin a goal reward, react to history entries, and redeem rewards.
- **View as Earner (Preview mode).** In-memory, read-only preview mode inside `AppController` that lets an Organizer or Owner inspect the Earner layout across every tab with all mutating actions blocked.
- **Household Profile.** Encrypted display labels (`memberAName`, `memberBName`, `assignerRoleLabel`, `earnerRoleLabel`, `currencyName`, `currencyEmoji`) plus customizable `quickNotes` presets.
- **Backup code / Pairing QR.** Per-Jar 256-bit AES-GCM key encoded as Base32 with a CRC-16 checksum (`starjar:v1:...`). Checked locally against the Jar's `keyFingerprint`; never sent to the server.
- **Cipher Envelope.** AES-256-GCM ciphertext (`{ v: 1, iv, ct }`) authenticated with entity, ID, and field AAD (`starjar:v1:<entity>:<id>:<field>` on the primary Jar, `starjar:v1:jar:<jarId>:<entity>:<id>:<field>` on additional Jars).
- **Activity Entry.** Append-only, monotonically sequenced (`seq`) ledger record for every point delta, role swap, or undo reversal (`bonus_awarded`, `points_deducted`, `quest_completed`, `quest_approved`, `reward_redeemed`, `reward_refunded`, `role_swapped`, `balance_reset`, `entry_reversed`). Supports per-member emoji reactions and local weekly recap summaries.
- **Role Swap.** Atomic command transferring `assignerSlot` to the other slot, optionally resetting `balance` to `0` (`balanceMode: "reset" | "keep"`).
- **Quest (Task).** Organizer-defined task with positive integer `points`, `requiresApproval`, `RecurrenceSchedule` (`none`, `daily`, `weekdays`, `weekly`, `interval`), `currentCycleKey`, `streakCount`, and optional encrypted check-in, rejection, and approval notes.
- **House Rule.** Ordered encrypted household rule (`title`, `detail`) with optional default bonus and deduction amounts for quick Organizer recording.
- **Reward / Redemption / Pinned Goal.** Organizer-defined item with positive integer `cost`, optional `stockRemaining`, and optional `cooldownHours`. Redeeming atomically deducts `cost` (requires `balance >= cost`) and creates a `pending` Redemption for Organizer delivery or refund. Any active reward can be pinned to show a progress bar.
- **Pause mode.** Jar-level pause flag that freezes recurring task streak decay while away without archiving tasks.
- **Custom Theme and Shared Theme Library.** Device-local or Jar-shared (client-side encrypted) theme definition overriding palette tokens, typography (`sans`, `serif`, or `rounded`), card style, backdrop pattern, and header emblem, alongside the three built-in presets (`minimal`, `warm`, `lottie`).
- **Offline Read Cache and Offline Write Queue.** Per-device IndexedDB stores encrypted with the Jar key so the PWA opens offline and queues supported mutations for idempotent replay when connectivity returns.
- **Discreet lock screen and quiet hours.** Per-device notification cover title and body (`public/sw.js`), per-Jar push mute toggles, and server-side timezone-aware quiet-hour windows that suppress push delivery overnight.
- **Privacy Lock.** Per-device, client-only 4-digit PBKDF2 PIN and background blur screen stored locally; never synced.
- **Idempotency Key.** Client-generated UUID sent via `Idempotency-Key` on state-changing mutations so retries and offline-queue replays return the cached response without double-applying ledger entries or WebSocket broadcasts.
