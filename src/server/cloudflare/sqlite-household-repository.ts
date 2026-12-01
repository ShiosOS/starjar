import * as v from "valibot";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
  StoredIdempotencyRecord,
} from "../use-cases/household-repository";
import {
  parseActivityReaction,
  parseActivityType,
  type ActivityEntry,
  type ActivityReaction,
  type ActivityReactionRecord,
  type NewActivityEntry,
} from "../../shared/domain/activity/activity-entry";
import { Household } from "../../shared/domain/household/household";
import { parseMemberSlot, type MemberSlot } from "../../shared/domain/household/member-slot";
import { Makeup, parseMakeupStatus } from "../../shared/domain/makeups/makeup";
import {
  parseNotificationEventType,
  type NotificationEventType,
  type PushSubscriptionRecord,
} from "../../shared/domain/notifications/notification-event";
import { parseQuestStatus, Quest } from "../../shared/domain/quests/quest";
import {
  validateRecurrenceSchedule,
  type RecurrenceSchedule,
} from "../../shared/domain/quests/recurrence";
import { parseRedemptionStatus, Redemption } from "../../shared/domain/rewards/redemption";
import { Reward } from "../../shared/domain/rewards/reward";
import { HouseRule } from "../../shared/domain/rules/house-rule";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";
import {
  cipherEnvelopeSchema,
  recurrenceScheduleSchema,
} from "../../shared/contracts/wire-schemas";

interface HouseholdStateRow extends Record<string, SqlStorageValue> {
  assigner_slot: string;
  balance: number;
  key_fingerprint: string;
  encrypted_profile: string;
  timezone: string;
  paused_at: number | null;
  pinned_reward_id: string | null;
  version: number;
  updated_at: number;
}

interface ActivityEntryRow extends Record<string, SqlStorageValue> {
  seq: number;
  id: string;
  entry_type: string;
  delta: number;
  balance_after: number;
  actor_slot: string;
  ref_id: string | null;
  encrypted_meta: string | null;
  created_at: number;
}

interface ActivityReactionRow extends Record<string, SqlStorageValue> {
  entry_id: string;
  member_slot: string;
  reaction: string;
  updated_at: number;
}

interface QuestRow extends Record<string, SqlStorageValue> {
  id: string;
  encrypted_payload: string;
  points: number;
  requires_approval: number;
  recurrence_type: string;
  recurrence_config: string;
  status: string;
  current_cycle_key: string;
  streak_count: number;
  last_completed_cycle: string | null;
  pending_submission_id: string | null;
  pending_note_enc: string | null;
  last_rejection_note_enc: string | null;
  last_approval_note_enc: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface HouseRuleRow extends Record<string, SqlStorageValue> {
  id: string;
  encrypted_payload: string;
  default_bonus_points: number | null;
  default_deduction_points: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface MakeupRow extends Record<string, SqlStorageValue> {
  id: string;
  rule_id: string | null;
  encrypted_payload: string;
  points_restored: number;
  status: string;
  pending_note_enc: string | null;
  last_feedback_note_enc: string | null;
  created_at: number;
  updated_at: number;
}

interface RewardRow extends Record<string, SqlStorageValue> {
  id: string;
  encrypted_payload: string;
  cost: number;
  stock_remaining: number | null;
  cooldown_hours: number | null;
  last_redeemed_at: number | null;
  active: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface RedemptionRow extends Record<string, SqlStorageValue> {
  id: string;
  reward_id: string;
  encrypted_snapshot: string;
  cost: number;
  status: string;
  redeemed_by: string;
  resolved_note_enc: string | null;
  created_at: number;
  resolved_at: number | null;
}

interface MaxSortRow extends Record<string, SqlStorageValue> {
  max_sort: number | null;
}

interface IdempotencyRow extends Record<string, SqlStorageValue> {
  status_code: number;
  response_json: string;
}

interface PushSubscriptionRow extends Record<string, SqlStorageValue> {
  id: string;
  member_slot: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled_events: string;
  quiet_start_minutes: number | null;
  quiet_end_minutes: number | null;
  timezone: string | null;
  created_at: number;
  last_seen_at: number;
}

interface CustomThemeRow extends Record<string, SqlStorageValue> {
  id: string;
  encrypted_payload: string;
  created_by: string;
  created_at: number;
  updated_at: number;
}

function parseStoredRecurrence(json: string): RecurrenceSchedule {
  return validateRecurrenceSchedule(v.parse(recurrenceScheduleSchema, JSON.parse(json)));
}

function mapActivityReactionRow(row: ActivityReactionRow): ActivityReactionRecord {
  const memberSlot = parseMemberSlot(row.member_slot);
  if (memberSlot === null) {
    throw new Error(`Corrupted member_slot in activity_reactions: ${row.member_slot}`);
  }
  const reaction = parseActivityReaction(row.reaction);
  if (reaction === null) {
    throw new Error(`Corrupted reaction in activity_reactions: ${row.reaction}`);
  }
  return {
    memberSlot,
    reaction,
    updatedAt: row.updated_at,
  };
}

function loadReactionsByEntryIds(
  sql: SqlStorage,
  entryIds: readonly string[],
): Map<string, ActivityReactionRecord[]> {
  const byEntryId = new Map<string, ActivityReactionRecord[]>();
  if (entryIds.length === 0) {
    return byEntryId;
  }
  const placeholders = entryIds.map(() => "?").join(", ");
  const rows = sql
    .exec<ActivityReactionRow>(
      `SELECT entry_id, member_slot, reaction, updated_at
       FROM activity_reactions
       WHERE entry_id IN (${placeholders})
       ORDER BY updated_at ASC, member_slot ASC`,
      ...entryIds,
    )
    .toArray();
  for (const row of rows) {
    const existing = byEntryId.get(row.entry_id);
    const mapped = mapActivityReactionRow(row);
    if (existing === undefined) {
      byEntryId.set(row.entry_id, [mapped]);
    } else {
      existing.push(mapped);
    }
  }
  return byEntryId;
}

function mapActivityRow(
  row: ActivityEntryRow,
  reactions: readonly ActivityReactionRecord[] = [],
): ActivityEntry {
  const entryType = parseActivityType(row.entry_type);
  if (entryType === null) {
    throw new Error(`Corrupted entry_type in activity_entries: ${row.entry_type}`);
  }
  const actorSlot = parseMemberSlot(row.actor_slot);
  if (actorSlot === null) {
    throw new Error(`Corrupted actor_slot in activity_entries: ${row.actor_slot}`);
  }
  const encryptedMeta =
    row.encrypted_meta === null
      ? null
      : v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_meta));

  return {
    seq: row.seq,
    id: row.id,
    entryType,
    delta: row.delta,
    balanceAfter: row.balance_after,
    actorSlot,
    refId: row.ref_id,
    encryptedMeta,
    createdAt: row.created_at,
    reactions,
  };
}

function mapQuestRow(row: QuestRow): Quest {
  const status = parseQuestStatus(row.status);
  if (status === null) {
    throw new Error(`Corrupted status in quests: ${row.status}`);
  }
  return Quest.rehydrate({
    id: row.id,
    encryptedPayload: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_payload)),
    points: row.points,
    requiresApproval: row.requires_approval === 1,
    recurrence: parseStoredRecurrence(row.recurrence_config),
    status,
    currentCycleKey: row.current_cycle_key,
    streakCount: row.streak_count,
    lastCompletedCycle: row.last_completed_cycle,
    pendingSubmissionId: row.pending_submission_id,
    pendingNoteEnc:
      row.pending_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.pending_note_enc)),
    lastRejectionNoteEnc:
      row.last_rejection_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.last_rejection_note_enc)),
    lastApprovalNoteEnc:
      row.last_approval_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.last_approval_note_enc)),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapHouseRuleRow(row: HouseRuleRow): HouseRule {
  return HouseRule.rehydrate({
    id: row.id,
    encryptedPayload: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_payload)),
    defaultBonusPoints: row.default_bonus_points,
    defaultDeductionPoints: row.default_deduction_points,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapMakeupRow(row: MakeupRow): Makeup {
  const status = parseMakeupStatus(row.status);
  if (status === null) {
    throw new Error(`Corrupted status in makeups: ${row.status}`);
  }
  return Makeup.rehydrate({
    id: row.id,
    ruleId: row.rule_id,
    encryptedPayload: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_payload)),
    pointsRestored: row.points_restored,
    status,
    pendingNoteEnc:
      row.pending_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.pending_note_enc)),
    lastFeedbackNoteEnc:
      row.last_feedback_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.last_feedback_note_enc)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapRewardRow(row: RewardRow): Reward {
  return Reward.rehydrate({
    id: row.id,
    encryptedPayload: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_payload)),
    cost: row.cost,
    stockRemaining: row.stock_remaining,
    cooldownHours: row.cooldown_hours,
    lastRedeemedAt: row.last_redeemed_at,
    active: row.active === 1,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapRedemptionRow(row: RedemptionRow): Redemption {
  const status = parseRedemptionStatus(row.status);
  if (status === null) {
    throw new Error(`Corrupted status in redemptions: ${row.status}`);
  }
  const redeemedBy = parseMemberSlot(row.redeemed_by);
  if (redeemedBy === null) {
    throw new Error(`Corrupted redeemed_by in redemptions: ${row.redeemed_by}`);
  }
  return Redemption.rehydrate({
    id: row.id,
    rewardId: row.reward_id,
    encryptedSnapshot: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_snapshot)),
    cost: row.cost,
    status,
    redeemedBy,
    resolvedNoteEnc:
      row.resolved_note_enc === null
        ? null
        : v.parse(cipherEnvelopeSchema, JSON.parse(row.resolved_note_enc)),
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  });
}

function mapPushSubscriptionRow(row: PushSubscriptionRow): PushSubscriptionRecord {
  const memberSlot = parseMemberSlot(row.member_slot);
  if (memberSlot === null) {
    throw new Error(`Corrupted member_slot in push_subscriptions: ${row.member_slot}`);
  }
  const rawEvents = v.parse(v.array(v.string()), JSON.parse(row.enabled_events));
  const enabledEvents: NotificationEventType[] = [];
  for (const item of rawEvents) {
    const parsed = parseNotificationEventType(item);
    if (parsed !== null) {
      enabledEvents.push(parsed);
    }
  }
  return {
    id: row.id,
    memberSlot,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    enabledEvents,
    quietStartMinutes: row.quiet_start_minutes,
    quietEndMinutes: row.quiet_end_minutes,
    timezone: row.timezone,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

function mapCustomThemeRow(row: CustomThemeRow): CustomThemeSnapshot {
  const createdBy = parseMemberSlot(row.created_by);
  if (createdBy === null) {
    throw new Error(`Corrupted created_by in custom_themes: ${row.created_by}`);
  }
  return {
    id: row.id,
    encryptedPayload: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_payload)),
    createdBy,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface SchemaVersionRow extends Record<string, SqlStorageValue> {
  version: number;
}

interface TableSqlRow extends Record<string, SqlStorageValue> {
  sql: string | null;
}

interface SqliteMigration {
  readonly version: number;
  readonly up: (sql: SqlStorage) => void;
}

const MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS household_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          assigner_slot TEXT NOT NULL,
          balance INTEGER NOT NULL,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS quests (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          points INTEGER NOT NULL CHECK (points > 0),
          requires_approval INTEGER NOT NULL DEFAULT 0,
          recurrence_type TEXT NOT NULL,
          recurrence_config TEXT NOT NULL,
          status TEXT NOT NULL,
          current_cycle_key TEXT NOT NULL,
          streak_count INTEGER NOT NULL DEFAULT 0,
          last_completed_cycle TEXT,
          pending_submission_id TEXT,
          pending_note_enc TEXT,
          last_rejection_note_enc TEXT,
          last_approval_note_enc TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS rewards (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          cost INTEGER NOT NULL CHECK (cost > 0),
          stock_remaining INTEGER,
          cooldown_hours INTEGER,
          last_redeemed_at INTEGER,
          active INTEGER NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS redemptions (
          id TEXT PRIMARY KEY,
          reward_id TEXT NOT NULL,
          encrypted_snapshot TEXT NOT NULL,
          cost INTEGER NOT NULL CHECK (cost > 0),
          status TEXT NOT NULL,
          redeemed_by TEXT NOT NULL,
          resolved_note_enc TEXT,
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS activity_entries (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          entry_type TEXT NOT NULL,
          delta INTEGER NOT NULL,
          balance_after INTEGER NOT NULL,
          actor_slot TEXT NOT NULL,
          ref_id TEXT,
          encrypted_meta TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS idempotency_keys (
          key TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          status_code INTEGER NOT NULL,
          response_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          member_slot TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          enabled_events TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    up(sql: SqlStorage): void {
      const questsTable = sql
        .exec<TableSqlRow>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'quests'")
        .toArray()[0];
      const createSql = questsTable?.sql ?? "";
      if (createSql.length > 0 && !createSql.includes("last_approval_note_enc")) {
        sql.exec("ALTER TABLE quests ADD COLUMN last_approval_note_enc TEXT");
      }

      sql.exec(`
        CREATE TABLE IF NOT EXISTS house_rules (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          default_bonus_points INTEGER,
          default_deduction_points INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS makeups (
          id TEXT PRIMARY KEY,
          rule_id TEXT,
          encrypted_payload TEXT NOT NULL,
          points_restored INTEGER NOT NULL DEFAULT 0 CHECK (points_restored >= 0),
          status TEXT NOT NULL,
          pending_note_enc TEXT,
          last_feedback_note_enc TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 3,
    up(sql: SqlStorage): void {
      const householdTable = sql
        .exec<TableSqlRow>(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'household_state'",
        )
        .toArray()[0];
      const householdSql = householdTable?.sql ?? "";
      if (householdSql.length > 0 && !householdSql.includes("paused_at")) {
        sql.exec("ALTER TABLE household_state ADD COLUMN paused_at INTEGER");
      }

      const pushTable = sql
        .exec<TableSqlRow>(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'push_subscriptions'",
        )
        .toArray()[0];
      const pushSql = pushTable?.sql ?? "";
      if (pushSql.length > 0) {
        if (!pushSql.includes("quiet_start_minutes")) {
          sql.exec("ALTER TABLE push_subscriptions ADD COLUMN quiet_start_minutes INTEGER");
        }
        if (!pushSql.includes("quiet_end_minutes")) {
          sql.exec("ALTER TABLE push_subscriptions ADD COLUMN quiet_end_minutes INTEGER");
        }
        if (!pushSql.includes("timezone")) {
          sql.exec("ALTER TABLE push_subscriptions ADD COLUMN timezone TEXT");
        }
      }
    },
  },
  {
    version: 4,
    up(sql: SqlStorage): void {
      const householdTable = sql
        .exec<TableSqlRow>(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'household_state'",
        )
        .toArray()[0];
      const householdSql = householdTable?.sql ?? "";
      if (householdSql.length > 0 && !householdSql.includes("pinned_reward_id")) {
        sql.exec("ALTER TABLE household_state ADD COLUMN pinned_reward_id TEXT");
      }

      sql.exec(`
        CREATE TABLE IF NOT EXISTS activity_reactions (
          entry_id TEXT NOT NULL,
          member_slot TEXT NOT NULL,
          reaction TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (entry_id, member_slot)
        );
      `);
    },
  },
  {
    version: 5,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS custom_themes (
          id TEXT PRIMARY KEY,
          encrypted_payload TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

export class SqliteHouseholdUnitOfWork implements HouseholdUnitOfWork {
  readonly #storage: DurableObjectStorage;
  #schemaReady = false;

  public constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
  }

  public ensureSchema(): void {
    if (this.#schemaReady) {
      return;
    }
    const sql = this.#storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);

    const versionRow = sql
      .exec<SchemaVersionRow>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
      .one();
    let currentVersion = versionRow.version;

    for (const migration of MIGRATIONS) {
      if (migration.version > currentVersion) {
        this.#storage.transactionSync(() => {
          migration.up(sql);
          sql.exec(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
            migration.version,
            Date.now(),
          );
        });
        currentVersion = migration.version;
      }
    }
    this.#schemaReady = true;
  }

  public run<T>(work: (repository: HouseholdRepository) => T): T {
    this.ensureSchema();
    const sql = this.#storage.sql;
    const repository: HouseholdRepository = {
      get(): Household | null {
        const rows = sql
          .exec<HouseholdStateRow>(
            `SELECT assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
                    paused_at, pinned_reward_id, version, updated_at
             FROM household_state
             WHERE id = 1`,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        const assignerSlot = parseMemberSlot(row.assigner_slot);
        if (assignerSlot === null) {
          throw new Error("Corrupted assigner_slot in household_state.");
        }
        const encryptedProfile = v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_profile));
        return Household.rehydrate({
          assignerSlot,
          balance: row.balance,
          keyFingerprint: row.key_fingerprint,
          encryptedProfile,
          timezone: row.timezone,
          pausedAt: row.paused_at,
          pinnedRewardId: row.pinned_reward_id,
          version: row.version,
          updatedAt: row.updated_at,
        });
      },

      save(household: Household): void {
        const snapshot = household.toSnapshot();
        sql.exec(
          `INSERT INTO household_state (
             id, assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
             paused_at, pinned_reward_id, version, updated_at
           ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             assigner_slot = excluded.assigner_slot,
             balance = excluded.balance,
             key_fingerprint = excluded.key_fingerprint,
             encrypted_profile = excluded.encrypted_profile,
             timezone = excluded.timezone,
             paused_at = excluded.paused_at,
             pinned_reward_id = excluded.pinned_reward_id,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          snapshot.assignerSlot,
          snapshot.balance,
          snapshot.keyFingerprint,
          JSON.stringify(snapshot.encryptedProfile),
          snapshot.timezone,
          snapshot.pausedAt,
          snapshot.pinnedRewardId,
          snapshot.version,
          snapshot.updatedAt,
        );
      },

      appendActivity(entry: NewActivityEntry): ActivityEntry {
        const rows = sql
          .exec<ActivityEntryRow>(
            `INSERT INTO activity_entries (
               id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             RETURNING seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at`,
            entry.id,
            entry.entryType,
            entry.delta,
            entry.balanceAfter,
            entry.actorSlot,
            entry.refId,
            entry.encryptedMeta === null ? null : JSON.stringify(entry.encryptedMeta),
            entry.createdAt,
          )
          .toArray();
        const inserted = rows[0];
        if (inserted === undefined) {
          throw new Error("Failed to insert activity entry.");
        }
        return mapActivityRow(inserted, []);
      },

      listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[] {
        const rows =
          beforeSeq !== undefined
            ? sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE seq < ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  beforeSeq,
                  limit,
                )
                .toArray()
            : sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   ORDER BY seq DESC
                   LIMIT ?`,
                  limit,
                )
                .toArray();
        const reactionsByEntryId = loadReactionsByEntryIds(
          sql,
          rows.map((row) => row.id),
        );
        return rows.map((row) => mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []));
      },

      getActivityEntry(id: string): ActivityEntry | null {
        const rows = sql
          .exec<ActivityEntryRow>(
            `SELECT seq, id, entry_type, delta, balance_after, actor_slot, ref_id, encrypted_meta, created_at
             FROM activity_entries
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        const reactionsByEntryId = loadReactionsByEntryIds(sql, [row.id]);
        return mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []);
      },

      hasReversalForEntry(targetEntryId: string): boolean {
        const rows = sql
          .exec<{ id: string }>(
            `SELECT id
             FROM activity_entries
             WHERE ref_id = ? AND entry_type IN ('bonus_awarded', 'points_deducted')
             LIMIT 1`,
            targetEntryId,
          )
          .toArray();
        return rows.length > 0;
      },

      setActivityReaction(
        entryId: string,
        memberSlot: MemberSlot,
        reaction: ActivityReaction | null,
        nowMs: number,
      ): void {
        if (reaction === null) {
          sql.exec(
            `DELETE FROM activity_reactions
             WHERE entry_id = ? AND member_slot = ?`,
            entryId,
            memberSlot,
          );
          return;
        }
        sql.exec(
          `INSERT INTO activity_reactions (entry_id, member_slot, reaction, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(entry_id, member_slot) DO UPDATE SET
             reaction = excluded.reaction,
             updated_at = excluded.updated_at`,
          entryId,
          memberSlot,
          reaction,
          nowMs,
        );
      },

      listQuests(includeArchived = false): readonly Quest[] {
        const rows = includeArchived
          ? sql
              .exec<QuestRow>(
                `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                        status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                        pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
                 FROM quests
                 ORDER BY sort_order ASC, created_at ASC`,
              )
              .toArray()
          : sql
              .exec<QuestRow>(
                `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                        status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                        pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
                 FROM quests
                 WHERE status != 'archived'
                 ORDER BY sort_order ASC, created_at ASC`,
              )
              .toArray();
        return rows.map(mapQuestRow);
      },

      getQuest(id: string): Quest | null {
        const rows = sql
          .exec<QuestRow>(
            `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                    status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                    pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
             FROM quests
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapQuestRow(row);
      },

      saveQuest(quest: Quest): void {
        const s = quest.toSnapshot();
        sql.exec(
          `INSERT INTO quests (
             id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
             status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
             pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             points = excluded.points,
             requires_approval = excluded.requires_approval,
             recurrence_type = excluded.recurrence_type,
             recurrence_config = excluded.recurrence_config,
             status = excluded.status,
             current_cycle_key = excluded.current_cycle_key,
             streak_count = excluded.streak_count,
             last_completed_cycle = excluded.last_completed_cycle,
             pending_submission_id = excluded.pending_submission_id,
             pending_note_enc = excluded.pending_note_enc,
             last_rejection_note_enc = excluded.last_rejection_note_enc,
             last_approval_note_enc = excluded.last_approval_note_enc,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          JSON.stringify(s.encryptedPayload),
          s.points,
          s.requiresApproval ? 1 : 0,
          s.recurrence.type,
          JSON.stringify(s.recurrence),
          s.status,
          s.currentCycleKey,
          s.streakCount,
          s.lastCompletedCycle,
          s.pendingSubmissionId,
          s.pendingNoteEnc === null ? null : JSON.stringify(s.pendingNoteEnc),
          s.lastRejectionNoteEnc === null ? null : JSON.stringify(s.lastRejectionNoteEnc),
          s.lastApprovalNoteEnc === null ? null : JSON.stringify(s.lastApprovalNoteEnc),
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      nextQuestSortOrder(): number {
        const row = sql.exec<MaxSortRow>("SELECT MAX(sort_order) AS max_sort FROM quests").one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listHouseRules(): readonly HouseRule[] {
        const rows = sql
          .exec<HouseRuleRow>(
            `SELECT id, encrypted_payload, default_bonus_points, default_deduction_points,
                    sort_order, created_at, updated_at
             FROM house_rules
             ORDER BY sort_order ASC, created_at ASC`,
          )
          .toArray();
        return rows.map(mapHouseRuleRow);
      },

      getHouseRule(id: string): HouseRule | null {
        const rows = sql
          .exec<HouseRuleRow>(
            `SELECT id, encrypted_payload, default_bonus_points, default_deduction_points,
                    sort_order, created_at, updated_at
             FROM house_rules
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapHouseRuleRow(row);
      },

      saveHouseRule(rule: HouseRule): void {
        const s = rule.toSnapshot();
        sql.exec(
          `INSERT INTO house_rules (
             id, encrypted_payload, default_bonus_points, default_deduction_points,
             sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             default_bonus_points = excluded.default_bonus_points,
             default_deduction_points = excluded.default_deduction_points,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          JSON.stringify(s.encryptedPayload),
          s.defaultBonusPoints,
          s.defaultDeductionPoints,
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      deleteHouseRule(id: string): boolean {
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM house_rules WHERE id = ?", id)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM house_rules WHERE id = ?", id);
        return true;
      },

      nextHouseRuleSortOrder(): number {
        const row = sql
          .exec<MaxSortRow>("SELECT MAX(sort_order) AS max_sort FROM house_rules")
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listMakeups(includeCleared = false): readonly Makeup[] {
        const rows = includeCleared
          ? sql
              .exec<MakeupRow>(
                `SELECT id, rule_id, encrypted_payload, points_restored, status,
                        pending_note_enc, last_feedback_note_enc, created_at, updated_at
                 FROM makeups
                 ORDER BY created_at DESC`,
              )
              .toArray()
          : sql
              .exec<MakeupRow>(
                `SELECT id, rule_id, encrypted_payload, points_restored, status,
                        pending_note_enc, last_feedback_note_enc, created_at, updated_at
                 FROM makeups
                 WHERE status != 'cleared'
                 ORDER BY created_at ASC`,
              )
              .toArray();
        return rows.map(mapMakeupRow);
      },

      getMakeup(id: string): Makeup | null {
        const rows = sql
          .exec<MakeupRow>(
            `SELECT id, rule_id, encrypted_payload, points_restored, status,
                    pending_note_enc, last_feedback_note_enc, created_at, updated_at
             FROM makeups
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapMakeupRow(row);
      },

      saveMakeup(makeup: Makeup): void {
        const s = makeup.toSnapshot();
        sql.exec(
          `INSERT INTO makeups (
             id, rule_id, encrypted_payload, points_restored, status,
             pending_note_enc, last_feedback_note_enc, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             rule_id = excluded.rule_id,
             encrypted_payload = excluded.encrypted_payload,
             points_restored = excluded.points_restored,
             status = excluded.status,
             pending_note_enc = excluded.pending_note_enc,
             last_feedback_note_enc = excluded.last_feedback_note_enc,
             updated_at = excluded.updated_at`,
          s.id,
          s.ruleId,
          JSON.stringify(s.encryptedPayload),
          s.pointsRestored,
          s.status,
          s.pendingNoteEnc === null ? null : JSON.stringify(s.pendingNoteEnc),
          s.lastFeedbackNoteEnc === null ? null : JSON.stringify(s.lastFeedbackNoteEnc),
          s.createdAt,
          s.updatedAt,
        );
      },

      listRewards(includeInactive = false): readonly Reward[] {
        const rows = includeInactive
          ? sql
              .exec<RewardRow>(
                `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                        last_redeemed_at, active, sort_order, created_at, updated_at
                 FROM rewards
                 ORDER BY sort_order ASC, created_at ASC`,
              )
              .toArray()
          : sql
              .exec<RewardRow>(
                `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                        last_redeemed_at, active, sort_order, created_at, updated_at
                 FROM rewards
                 WHERE active = 1
                 ORDER BY sort_order ASC, created_at ASC`,
              )
              .toArray();
        return rows.map(mapRewardRow);
      },

      getReward(id: string): Reward | null {
        const rows = sql
          .exec<RewardRow>(
            `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                    last_redeemed_at, active, sort_order, created_at, updated_at
             FROM rewards
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRewardRow(row);
      },

      saveReward(reward: Reward): void {
        const s = reward.toSnapshot();
        sql.exec(
          `INSERT INTO rewards (
             id, encrypted_payload, cost, stock_remaining, cooldown_hours,
             last_redeemed_at, active, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             cost = excluded.cost,
             stock_remaining = excluded.stock_remaining,
             cooldown_hours = excluded.cooldown_hours,
             last_redeemed_at = excluded.last_redeemed_at,
             active = excluded.active,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          JSON.stringify(s.encryptedPayload),
          s.cost,
          s.stockRemaining,
          s.cooldownHours,
          s.lastRedeemedAt,
          s.active ? 1 : 0,
          s.sortOrder,
          s.createdAt,
          s.updatedAt,
        );
      },

      nextRewardSortOrder(): number {
        const row = sql.exec<MaxSortRow>("SELECT MAX(sort_order) AS max_sort FROM rewards").one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listRedemptions(limit = 50): readonly Redemption[] {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    resolved_note_enc, created_at, resolved_at
             FROM redemptions
             ORDER BY created_at DESC
             LIMIT ?`,
            limit,
          )
          .toArray();
        return rows.map(mapRedemptionRow);
      },

      getRedemption(id: string): Redemption | null {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    resolved_note_enc, created_at, resolved_at
             FROM redemptions
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRedemptionRow(row);
      },

      saveRedemption(redemption: Redemption): void {
        const s = redemption.toSnapshot();
        sql.exec(
          `INSERT INTO redemptions (
             id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
             resolved_note_enc, created_at, resolved_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             status = excluded.status,
             resolved_note_enc = excluded.resolved_note_enc,
             resolved_at = excluded.resolved_at`,
          s.id,
          s.rewardId,
          JSON.stringify(s.encryptedSnapshot),
          s.cost,
          s.status,
          s.redeemedBy,
          s.resolvedNoteEnc === null ? null : JSON.stringify(s.resolvedNoteEnc),
          s.createdAt,
          s.resolvedAt,
        );
      },

      listCustomThemes(): CustomThemeSnapshot[] {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_at, updated_at
             FROM custom_themes
             ORDER BY created_at ASC, id ASC`,
          )
          .toArray();
        return rows.map(mapCustomThemeRow);
      },

      getCustomTheme(id: string): CustomThemeSnapshot | null {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_at, updated_at
             FROM custom_themes
             WHERE id = ?`,
            id,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapCustomThemeRow(row);
      },

      saveCustomTheme(theme: CustomThemeSnapshot): void {
        sql.exec(
          `INSERT INTO custom_themes (
             id, encrypted_payload, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             updated_at = excluded.updated_at`,
          theme.id,
          JSON.stringify(theme.encryptedPayload),
          theme.createdBy,
          theme.createdAt,
          theme.updatedAt,
        );
      },

      deleteCustomTheme(id: string): boolean {
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM custom_themes WHERE id = ?", id)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM custom_themes WHERE id = ?", id);
        return true;
      },

      listPushSubscriptions(memberSlot?: MemberSlot): readonly PushSubscriptionRecord[] {
        const rows =
          memberSlot !== undefined
            ? sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, endpoint, p256dh, auth, enabled_events,
                          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
                   FROM push_subscriptions
                   WHERE member_slot = ?
                   ORDER BY created_at ASC`,
                  memberSlot,
                )
                .toArray()
            : sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, endpoint, p256dh, auth, enabled_events,
                          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
                   FROM push_subscriptions
                   ORDER BY created_at ASC`,
                )
                .toArray();
        return rows.map(mapPushSubscriptionRow);
      },

      upsertPushSubscription(subscription: PushSubscriptionRecord): void {
        sql.exec(
          `INSERT INTO push_subscriptions (
             id, member_slot, endpoint, p256dh, auth, enabled_events,
             quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET
             member_slot = excluded.member_slot,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             enabled_events = excluded.enabled_events,
             quiet_start_minutes = excluded.quiet_start_minutes,
             quiet_end_minutes = excluded.quiet_end_minutes,
             timezone = excluded.timezone,
             last_seen_at = excluded.last_seen_at`,
          subscription.id,
          subscription.memberSlot,
          subscription.endpoint,
          subscription.p256dh,
          subscription.auth,
          JSON.stringify(subscription.enabledEvents),
          subscription.quietStartMinutes,
          subscription.quietEndMinutes,
          subscription.timezone,
          subscription.createdAt,
          subscription.lastSeenAt,
        );
      },

      deletePushSubscription(endpoint: string, memberSlot?: MemberSlot): void {
        if (memberSlot !== undefined) {
          sql.exec(
            `DELETE FROM push_subscriptions WHERE endpoint = ? AND member_slot = ?`,
            endpoint,
            memberSlot,
          );
          return;
        }
        sql.exec(`DELETE FROM push_subscriptions WHERE endpoint = ?`, endpoint);
      },

      getIdempotentResult(key: string, actor: MemberSlot): StoredIdempotencyRecord | null {
        const rows = sql
          .exec<IdempotencyRow>(
            `SELECT status_code, response_json
             FROM idempotency_keys
             WHERE key = ? AND member_slot = ?`,
            key,
            actor,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        return { responseJson: row.response_json };
      },

      saveIdempotentResult(
        key: string,
        actor: MemberSlot,
        responseJson: string,
        nowMs: number,
      ): void {
        sql.exec(
          `INSERT OR IGNORE INTO idempotency_keys (key, member_slot, status_code, response_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          key,
          actor,
          0,
          responseJson,
          nowMs,
        );
      },

      pruneIdempotencyKeys(olderThanMs: number): void {
        sql.exec(`DELETE FROM idempotency_keys WHERE created_at < ?`, olderThanMs);
      },
    };

    return this.#storage.transactionSync(() => work(repository));
  }
}
