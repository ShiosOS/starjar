import * as v from "valibot";
import type {
  HouseholdRepository,
  HouseholdUnitOfWork,
  MultiJarRepository,
  MultiJarUnitOfWork,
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
import {
  otherMemberSlot,
  parseMemberSlot,
  type MemberSlot,
} from "../../shared/domain/household/member-slot";
import {
  assignerSlotForJar,
  parseJarRole,
  parseJarStatus,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
  type JarSummary,
  type MemberId,
} from "../../shared/domain/jars/jar";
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
import { DomainError } from "../../shared/domain/shared/errors";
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

interface MemberRow extends Record<string, SqlStorageValue> {
  id: string;
  email: string;
  is_admin: number;
  can_create_jars: number;
  invited_by: string | null;
  created_at: number;
  revoked_at: number | null;
}

interface JarRow extends Record<string, SqlStorageValue> {
  id: string;
  owner_member_id: string;
  earner_member_id: string;
  assigner_slot: string;
  balance: number;
  key_fingerprint: string;
  encrypted_profile: string;
  timezone: string;
  status: string;
  paused_at: number | null;
  pinned_reward_id: string | null;
  version: number;
  created_at: number;
  updated_at: number;
}

interface JarMemberRow extends Record<string, SqlStorageValue> {
  jar_id: string;
  member_id: string;
  role: string;
  created_at: number;
}

interface JarWithRoleRow extends JarRow {
  caller_role: string;
}

interface CountRow extends Record<string, SqlStorageValue> {
  count: number;
}

interface ActivityEntryRow extends Record<string, SqlStorageValue> {
  seq: number;
  id: string;
  entry_type: string;
  delta: number;
  balance_after: number;
  actor_slot: string;
  actor_member_id: string | null;
  ref_id: string | null;
  encrypted_meta: string | null;
  created_at: number;
}

interface ActivityReactionRow extends Record<string, SqlStorageValue> {
  entry_id: string;
  member_id: string;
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
  redeemed_by_member_id: string | null;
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
  member_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled_events: string;
  muted_jar_ids: string;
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
  created_by_member_id: string | null;
  created_at: number;
  updated_at: number;
}

function parseStoredRecurrence(json: string): RecurrenceSchedule {
  return validateRecurrenceSchedule(v.parse(recurrenceScheduleSchema, JSON.parse(json)));
}

function mapMemberRow(row: MemberRow): InstanceMember {
  return {
    id: row.id,
    email: row.email,
    isAdmin: row.is_admin === 1,
    canCreateJars: row.can_create_jars === 1,
    invitedBy: row.invited_by,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

function mapJarRow(row: JarRow): JarSnapshot {
  const status = parseJarStatus(row.status);
  if (status === null) {
    throw new Error(`Corrupted status in jars: ${row.status}`);
  }
  const assignerSlot =
    parseMemberSlot(row.assigner_slot) ??
    assignerSlotForJar({ ownerMemberId: row.owner_member_id });
  return {
    id: row.id,
    ownerMemberId: row.owner_member_id,
    earnerMemberId: row.earner_member_id,
    assignerSlot,
    balance: row.balance,
    keyFingerprint: row.key_fingerprint,
    encryptedProfile: v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_profile)),
    timezone: row.timezone,
    status,
    pausedAt: row.paused_at,
    pinnedRewardId: row.pinned_reward_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJarMemberRow(row: JarMemberRow): JarMember {
  const role = parseJarRole(row.role);
  if (role === null) {
    throw new Error(`Corrupted role in jar_members: ${row.role}`);
  }
  return {
    jarId: row.jar_id,
    memberId: row.member_id,
    role,
    createdAt: row.created_at,
  };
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
    ...(row.member_id !== memberSlot ? { memberId: row.member_id } : {}),
    reaction,
    updatedAt: row.updated_at,
  };
}

function loadReactionsByEntryIds(
  sql: SqlStorage,
  jarId: string,
  entryIds: readonly string[],
): Map<string, ActivityReactionRecord[]> {
  const byEntryId = new Map<string, ActivityReactionRecord[]>();
  if (entryIds.length === 0) {
    return byEntryId;
  }
  const placeholders = entryIds.map(() => "?").join(", ");
  const rows = sql
    .exec<ActivityReactionRow>(
      `SELECT entry_id, member_id, member_slot, reaction, updated_at
       FROM activity_reactions
       WHERE jar_id = ? AND entry_id IN (${placeholders})
       ORDER BY updated_at ASC, member_id ASC`,
      jarId,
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
    actorMemberId: row.actor_member_id ?? actorSlot,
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
    redeemedByMemberId: row.redeemed_by_member_id ?? redeemedBy,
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
  const mutedJarIds = v.parse(v.array(v.string()), JSON.parse(row.muted_jar_ids));
  return {
    id: row.id,
    memberSlot,
    memberId: row.member_id ?? memberSlot,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    enabledEvents,
    mutedJarIds,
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
    ...(row.created_by_member_id !== null && row.created_by_member_id !== createdBy
      ? { createdByMemberId: row.created_by_member_id }
      : {}),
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

function getTableCreateSql(sql: SqlStorage, tableName: string): string {
  const row = sql
    .exec<TableSqlRow>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", tableName)
    .toArray()[0];
  return row?.sql ?? "";
}

function addColumnIfMissing(
  sql: SqlStorage,
  tableName: string,
  columnName: string,
  columnDefinition: string,
): boolean {
  const createSql = getTableCreateSql(sql, tableName);
  if (createSql.length === 0) {
    return false;
  }
  if (!createSql.includes(columnName)) {
    sql.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`);
  }
  return true;
}

const JAR_PARTITIONED_TABLES = [
  "quests",
  "house_rules",
  "makeups",
  "rewards",
  "redemptions",
  "activity_entries",
  "custom_themes",
] as const;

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
      addColumnIfMissing(sql, "quests", "last_approval_note_enc", "TEXT");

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
      addColumnIfMissing(sql, "household_state", "paused_at", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "quiet_start_minutes", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "quiet_end_minutes", "INTEGER");
      addColumnIfMissing(sql, "push_subscriptions", "timezone", "TEXT");
    },
  },
  {
    version: 4,
    up(sql: SqlStorage): void {
      addColumnIfMissing(sql, "household_state", "pinned_reward_id", "TEXT");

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
  {
    version: 6,
    up(sql: SqlStorage): void {
      sql.exec(`
        CREATE TABLE IF NOT EXISTS members (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          is_admin INTEGER NOT NULL DEFAULT 0,
          can_create_jars INTEGER NOT NULL DEFAULT 0,
          invited_by TEXT,
          created_at INTEGER NOT NULL,
          revoked_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS jars (
          id TEXT PRIMARY KEY,
          owner_member_id TEXT NOT NULL,
          earner_member_id TEXT NOT NULL,
          balance INTEGER NOT NULL DEFAULT 0,
          key_fingerprint TEXT NOT NULL,
          encrypted_profile TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          status TEXT NOT NULL DEFAULT 'active',
          paused_at INTEGER,
          pinned_reward_id TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS jar_members (
          jar_id TEXT NOT NULL,
          member_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('owner', 'organizer', 'earner')),
          created_at INTEGER NOT NULL,
          PRIMARY KEY (jar_id, member_id)
        );

        CREATE INDEX IF NOT EXISTS idx_jar_members_member_id ON jar_members(member_id);
      `);

      for (const table of JAR_PARTITIONED_TABLES) {
        if (addColumnIfMissing(sql, table, "jar_id", `TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}'`)) {
          sql.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_jar_id ON ${table}(jar_id)`);
        }
      }

      if (addColumnIfMissing(sql, "activity_entries", "actor_member_id", "TEXT")) {
        sql.exec(
          "UPDATE activity_entries SET actor_member_id = actor_slot WHERE actor_member_id IS NULL",
        );
      }

      if (addColumnIfMissing(sql, "redemptions", "redeemed_by_member_id", "TEXT")) {
        sql.exec(
          "UPDATE redemptions SET redeemed_by_member_id = redeemed_by WHERE redeemed_by_member_id IS NULL",
        );
      }

      if (addColumnIfMissing(sql, "custom_themes", "created_by_member_id", "TEXT")) {
        sql.exec(
          "UPDATE custom_themes SET created_by_member_id = created_by WHERE created_by_member_id IS NULL",
        );
      }

      const reactionsSql = getTableCreateSql(sql, "activity_reactions");
      if (reactionsSql.length > 0 && !reactionsSql.includes("member_id")) {
        sql.exec(`
          CREATE TABLE activity_reactions_v6 (
            entry_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            member_slot TEXT NOT NULL,
            reaction TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (entry_id, member_id)
          );
          INSERT INTO activity_reactions_v6 (entry_id, member_id, member_slot, reaction, updated_at)
          SELECT entry_id, member_slot, member_slot, reaction, updated_at FROM activity_reactions;
          DROP TABLE activity_reactions;
          ALTER TABLE activity_reactions_v6 RENAME TO activity_reactions;
        `);
      }

      if (getTableCreateSql(sql, "household_state").length > 0) {
        const legacyRows = sql
          .exec<HouseholdStateRow>(
            `SELECT assigner_slot, balance, key_fingerprint, encrypted_profile, timezone,
                    paused_at, pinned_reward_id, version, updated_at
             FROM household_state
             WHERE id = 1`,
          )
          .toArray();
        const legacy = legacyRows[0];
        const existingPrimary = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", PRIMARY_JAR_ID)
          .toArray();
        if (legacy !== undefined && existingPrimary.length === 0) {
          const ownerSlot = parseMemberSlot(legacy.assigner_slot) ?? "member_a";
          const earnerSlot = otherMemberSlot(ownerSlot);
          sql.exec(
            `INSERT INTO jars (
               id, owner_member_id, earner_member_id, balance, key_fingerprint, encrypted_profile,
               timezone, status, paused_at, pinned_reward_id, version, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
            PRIMARY_JAR_ID,
            ownerSlot,
            earnerSlot,
            legacy.balance,
            legacy.key_fingerprint,
            legacy.encrypted_profile,
            legacy.timezone,
            legacy.paused_at,
            legacy.pinned_reward_id,
            legacy.version,
            legacy.updated_at,
            legacy.updated_at,
          );
          sql.exec(
            `INSERT OR IGNORE INTO jar_members (jar_id, member_id, role, created_at)
             VALUES (?, ?, 'owner', ?), (?, ?, 'earner', ?)`,
            PRIMARY_JAR_ID,
            ownerSlot,
            legacy.updated_at,
            PRIMARY_JAR_ID,
            earnerSlot,
            legacy.updated_at,
          );
        }
      }
    },
  },
  {
    version: 7,
    up(sql: SqlStorage): void {
      if (addColumnIfMissing(sql, "push_subscriptions", "member_id", "TEXT")) {
        sql.exec("UPDATE push_subscriptions SET member_id = member_slot WHERE member_id IS NULL");
        sql.exec(
          "CREATE INDEX IF NOT EXISTS idx_push_subscriptions_member_id ON push_subscriptions(member_id)",
        );
      }
      addColumnIfMissing(sql, "push_subscriptions", "muted_jar_ids", "TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    version: 8,
    up(sql: SqlStorage): void {
      const hasTable = (tableName: string): boolean => getTableCreateSql(sql, tableName).length > 0;

      if (addColumnIfMissing(sql, "jars", "assigner_slot", "TEXT NOT NULL DEFAULT 'member_a'")) {
        sql.exec(
          `UPDATE jars
           SET assigner_slot = CASE
             WHEN owner_member_id = 'member_b' THEN 'member_b'
             ELSE 'member_a'
           END`,
        );
      }

      if (hasTable("quests")) {
        sql.exec(`
          CREATE TABLE quests_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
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
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO quests_v8 (
            id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
            status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
            pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                 status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                 pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
          FROM quests;
          DROP TABLE quests;
          ALTER TABLE quests_v8 RENAME TO quests;
          CREATE INDEX IF NOT EXISTS idx_quests_jar_id ON quests(jar_id);
        `);
      }

      if (hasTable("house_rules")) {
        sql.exec(`
          CREATE TABLE house_rules_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            default_bonus_points INTEGER,
            default_deduction_points INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO house_rules_v8 (
            id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
            sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
                 sort_order, created_at, updated_at
          FROM house_rules;
          DROP TABLE house_rules;
          ALTER TABLE house_rules_v8 RENAME TO house_rules;
          CREATE INDEX IF NOT EXISTS idx_house_rules_jar_id ON house_rules(jar_id);
        `);
      }

      if (hasTable("makeups")) {
        sql.exec(`
          CREATE TABLE makeups_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            rule_id TEXT,
            encrypted_payload TEXT NOT NULL,
            points_restored INTEGER NOT NULL DEFAULT 0 CHECK (points_restored >= 0),
            status TEXT NOT NULL,
            pending_note_enc TEXT,
            last_feedback_note_enc TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO makeups_v8 (
            id, jar_id, rule_id, encrypted_payload, points_restored, status,
            pending_note_enc, last_feedback_note_enc, created_at, updated_at
          )
          SELECT id, jar_id, rule_id, encrypted_payload, points_restored, status,
                 pending_note_enc, last_feedback_note_enc, created_at, updated_at
          FROM makeups;
          DROP TABLE makeups;
          ALTER TABLE makeups_v8 RENAME TO makeups;
          CREATE INDEX IF NOT EXISTS idx_makeups_jar_id ON makeups(jar_id);
        `);
      }

      if (hasTable("rewards")) {
        sql.exec(`
          CREATE TABLE rewards_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            cost INTEGER NOT NULL CHECK (cost > 0),
            stock_remaining INTEGER,
            cooldown_hours INTEGER,
            last_redeemed_at INTEGER,
            active INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO rewards_v8 (
            id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
            last_redeemed_at, active, sort_order, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                 last_redeemed_at, active, sort_order, created_at, updated_at
          FROM rewards;
          DROP TABLE rewards;
          ALTER TABLE rewards_v8 RENAME TO rewards;
          CREATE INDEX IF NOT EXISTS idx_rewards_jar_id ON rewards(jar_id);
        `);
      }

      if (hasTable("redemptions")) {
        sql.exec(`
          CREATE TABLE redemptions_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            reward_id TEXT NOT NULL,
            encrypted_snapshot TEXT NOT NULL,
            cost INTEGER NOT NULL CHECK (cost > 0),
            status TEXT NOT NULL,
            redeemed_by TEXT NOT NULL,
            redeemed_by_member_id TEXT,
            resolved_note_enc TEXT,
            created_at INTEGER NOT NULL,
            resolved_at INTEGER,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO redemptions_v8 (
            id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
            redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
          )
          SELECT id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                 redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
          FROM redemptions;
          DROP TABLE redemptions;
          ALTER TABLE redemptions_v8 RENAME TO redemptions;
          CREATE INDEX IF NOT EXISTS idx_redemptions_jar_id ON redemptions(jar_id);
        `);
      }

      if (hasTable("custom_themes")) {
        sql.exec(`
          CREATE TABLE custom_themes_v8 (
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            encrypted_payload TEXT NOT NULL,
            created_by TEXT NOT NULL,
            created_by_member_id TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, id)
          );
          INSERT INTO custom_themes_v8 (
            id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
          )
          SELECT id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
          FROM custom_themes;
          DROP TABLE custom_themes;
          ALTER TABLE custom_themes_v8 RENAME TO custom_themes;
          CREATE INDEX IF NOT EXISTS idx_custom_themes_jar_id ON custom_themes(jar_id);
        `);
      }

      if (hasTable("activity_entries")) {
        sql.exec(`
          CREATE TABLE activity_entries_v8 (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL,
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            entry_type TEXT NOT NULL,
            delta INTEGER NOT NULL,
            balance_after INTEGER NOT NULL,
            actor_slot TEXT NOT NULL,
            actor_member_id TEXT,
            ref_id TEXT,
            encrypted_meta TEXT,
            created_at INTEGER NOT NULL,
            UNIQUE (jar_id, id)
          );
          INSERT INTO activity_entries_v8 (
            seq, id, jar_id, entry_type, delta, balance_after, actor_slot,
            actor_member_id, ref_id, encrypted_meta, created_at
          )
          SELECT seq, id, jar_id, entry_type, delta, balance_after, actor_slot,
                 actor_member_id, ref_id, encrypted_meta, created_at
          FROM activity_entries;
          DROP TABLE activity_entries;
          ALTER TABLE activity_entries_v8 RENAME TO activity_entries;
          CREATE INDEX IF NOT EXISTS idx_activity_entries_jar_id ON activity_entries(jar_id);
        `);
      }

      if (hasTable("activity_reactions")) {
        const jarIdExpr = hasTable("activity_entries")
          ? `COALESCE(
               (SELECT ae.jar_id FROM activity_entries ae WHERE ae.id = ar.entry_id LIMIT 1),
               '${PRIMARY_JAR_ID}'
             )`
          : `'${PRIMARY_JAR_ID}'`;
        sql.exec(`
          CREATE TABLE activity_reactions_v8 (
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            entry_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            member_slot TEXT NOT NULL,
            reaction TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, entry_id, member_id)
          );
          INSERT OR IGNORE INTO activity_reactions_v8 (
            jar_id, entry_id, member_id, member_slot, reaction, updated_at
          )
          SELECT ${jarIdExpr},
                 ar.entry_id, ar.member_id, ar.member_slot, ar.reaction, ar.updated_at
          FROM activity_reactions ar;
          DROP TABLE activity_reactions;
          ALTER TABLE activity_reactions_v8 RENAME TO activity_reactions;
        `);
      }

      if (hasTable("idempotency_keys")) {
        const hasJars = hasTable("jars");
        const jarIdExpr = hasJars
          ? `CASE
               WHEN instr(key, ':') > 0 AND EXISTS (SELECT 1 FROM jars WHERE id = substr(key, 1, instr(key, ':') - 1))
                 THEN substr(key, 1, instr(key, ':') - 1)
               ELSE '${PRIMARY_JAR_ID}'
             END`
          : `'${PRIMARY_JAR_ID}'`;
        const keyExpr = hasJars
          ? `CASE
               WHEN instr(key, ':') > 0 AND EXISTS (SELECT 1 FROM jars WHERE id = substr(key, 1, instr(key, ':') - 1))
                 THEN substr(key, instr(key, ':') + 1)
               ELSE key
             END`
          : "key";
        sql.exec(`
          CREATE TABLE idempotency_keys_v8 (
            jar_id TEXT NOT NULL DEFAULT '${PRIMARY_JAR_ID}',
            member_slot TEXT NOT NULL,
            key TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            response_json TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (jar_id, member_slot, key)
          );
          INSERT OR IGNORE INTO idempotency_keys_v8 (
            jar_id, member_slot, key, status_code, response_json, created_at
          )
          SELECT ${jarIdExpr},
                 member_slot,
                 ${keyExpr},
                 status_code,
                 response_json,
                 created_at
          FROM idempotency_keys;
          DROP TABLE idempotency_keys;
          ALTER TABLE idempotency_keys_v8 RENAME TO idempotency_keys;
          CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON idempotency_keys(created_at);
        `);
      }
    },
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

export class SqliteHouseholdUnitOfWork implements MultiJarUnitOfWork {
  readonly #storage: DurableObjectStorage;
  #schemaReady = false;
  #inTransaction = false;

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
        this.#withTransaction(() => {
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
    return this.forJar(PRIMARY_JAR_ID).run(work);
  }

  public forJar(jarId: string, actorMemberId?: MemberId): HouseholdUnitOfWork {
    return {
      run: <T>(work: (repository: HouseholdRepository) => T): T => {
        this.ensureSchema();
        return this.#withTransaction(() =>
          work(this.#createJarRepository(this.#storage.sql, jarId, actorMemberId)),
        );
      },
    };
  }

  public runMultiJar<T>(work: (repository: MultiJarRepository) => T): T {
    this.ensureSchema();
    return this.#withTransaction(() => work(this.#createMultiJarRepository(this.#storage.sql)));
  }

  #withTransaction<T>(work: () => T): T {
    if (this.#inTransaction) {
      return work();
    }
    this.#inTransaction = true;
    try {
      return this.#storage.transactionSync(work);
    } finally {
      this.#inTransaction = false;
    }
  }

  #createMultiJarRepository(sql: SqlStorage): MultiJarRepository {
    const loadJarMembers = (jarId: string): readonly JarMember[] => {
      const rows = sql
        .exec<JarMemberRow>(
          `SELECT jar_id, member_id, role, created_at
           FROM jar_members
           WHERE jar_id = ?
           ORDER BY created_at ASC, member_id ASC`,
          jarId,
        )
        .toArray();
      return rows.map(mapJarMemberRow);
    };

    const countPendingApprovals = (jarId: string): number => {
      const pendingQuests = sql
        .exec<CountRow>(
          "SELECT COUNT(*) AS count FROM quests WHERE jar_id = ? AND status = 'pending_approval'",
          jarId,
        )
        .one().count;
      const pendingMakeups = sql
        .exec<CountRow>(
          "SELECT COUNT(*) AS count FROM makeups WHERE jar_id = ? AND status = 'pending_signoff'",
          jarId,
        )
        .one().count;
      const pendingRedemptions = sql
        .exec<CountRow>(
          "SELECT COUNT(*) AS count FROM redemptions WHERE jar_id = ? AND status = 'pending'",
          jarId,
        )
        .one().count;
      return pendingQuests + pendingMakeups + pendingRedemptions;
    };

    return {
      listMembers(includeRevoked: boolean): readonly InstanceMember[] {
        const rows = includeRevoked
          ? sql
              .exec<MemberRow>(
                `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
                 FROM members
                 ORDER BY created_at ASC, id ASC`,
              )
              .toArray()
          : sql
              .exec<MemberRow>(
                `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
                 FROM members
                 WHERE revoked_at IS NULL
                 ORDER BY created_at ASC, id ASC`,
              )
              .toArray();
        return rows.map(mapMemberRow);
      },

      getMemberById(id: MemberId): InstanceMember | null {
        const row = sql
          .exec<MemberRow>(
            `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
             FROM members
             WHERE id = ?`,
            id,
          )
          .toArray()[0];
        return row === undefined ? null : mapMemberRow(row);
      },

      getMemberByEmail(email: string): InstanceMember | null {
        const row = sql
          .exec<MemberRow>(
            `SELECT id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
             FROM members
             WHERE email = ?`,
            email,
          )
          .toArray()[0];
        return row === undefined ? null : mapMemberRow(row);
      },

      saveMember(member: InstanceMember): void {
        sql.exec(
          `INSERT INTO members (
             id, email, is_admin, can_create_jars, invited_by, created_at, revoked_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             email = excluded.email,
             is_admin = excluded.is_admin,
             can_create_jars = excluded.can_create_jars,
             invited_by = excluded.invited_by,
             revoked_at = excluded.revoked_at`,
          member.id,
          member.email,
          member.isAdmin ? 1 : 0,
          member.canCreateJars ? 1 : 0,
          member.invitedBy,
          member.createdAt,
          member.revokedAt,
        );
      },

      countActiveAdmins(): number {
        return sql
          .exec<CountRow>(
            "SELECT COUNT(*) AS count FROM members WHERE is_admin = 1 AND revoked_at IS NULL",
          )
          .one().count;
      },

      listJarsForMember(memberId: MemberId): readonly JarSummary[] {
        const rows = sql
          .exec<JarWithRoleRow>(
            `SELECT j.id, j.owner_member_id, j.earner_member_id, j.assigner_slot, j.balance,
                    j.key_fingerprint, j.encrypted_profile, j.timezone, j.status, j.paused_at,
                    j.pinned_reward_id, j.version, j.created_at, j.updated_at, jm.role AS caller_role
             FROM jars j
             INNER JOIN jar_members jm ON jm.jar_id = j.id
             WHERE jm.member_id = ?
             ORDER BY j.created_at ASC, j.id ASC`,
            memberId,
          )
          .toArray();
        return rows.map((row) => {
          const role = parseJarRole(row.caller_role);
          if (role === null) {
            throw new Error(`Corrupted role in jar_members: ${row.caller_role}`);
          }
          const jar = mapJarRow(row);
          return {
            jar,
            role,
            members: loadJarMembers(jar.id),
            pendingApprovalsCount: countPendingApprovals(jar.id),
          };
        });
      },

      getJar(jarId: string): JarSnapshot | null {
        const row = sql
          .exec<JarRow>(
            `SELECT id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
                    encrypted_profile, timezone, status, paused_at, pinned_reward_id,
                    version, created_at, updated_at
             FROM jars
             WHERE id = ?`,
            jarId,
          )
          .toArray()[0];
        return row === undefined ? null : mapJarRow(row);
      },

      saveJar(jar: JarSnapshot): void {
        const assignerSlot = assignerSlotForJar(jar);
        sql.exec(
          `INSERT INTO jars (
             id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
             encrypted_profile, timezone, status, paused_at, pinned_reward_id,
             version, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             owner_member_id = excluded.owner_member_id,
             earner_member_id = excluded.earner_member_id,
             assigner_slot = excluded.assigner_slot,
             balance = excluded.balance,
             key_fingerprint = excluded.key_fingerprint,
             encrypted_profile = excluded.encrypted_profile,
             timezone = excluded.timezone,
             status = excluded.status,
             paused_at = excluded.paused_at,
             pinned_reward_id = excluded.pinned_reward_id,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          jar.id,
          jar.ownerMemberId,
          jar.earnerMemberId,
          assignerSlot,
          jar.balance,
          jar.keyFingerprint,
          JSON.stringify(jar.encryptedProfile),
          jar.timezone,
          jar.status,
          jar.pausedAt,
          jar.pinnedRewardId,
          jar.version,
          jar.createdAt,
          jar.updatedAt,
        );
      },

      deleteJar(jarId: string): boolean {
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", jarId)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM activity_reactions WHERE jar_id = ?", jarId);
        sql.exec("DELETE FROM idempotency_keys WHERE jar_id = ?", jarId);
        for (const table of JAR_PARTITIONED_TABLES) {
          sql.exec(`DELETE FROM ${table} WHERE jar_id = ?`, jarId);
        }
        sql.exec("DELETE FROM jar_members WHERE jar_id = ?", jarId);
        sql.exec("DELETE FROM jars WHERE id = ?", jarId);
        return true;
      },

      listJarMembers: loadJarMembers,

      getJarMember(jarId: string, memberId: MemberId): JarMember | null {
        const row = sql
          .exec<JarMemberRow>(
            `SELECT jar_id, member_id, role, created_at
             FROM jar_members
             WHERE jar_id = ? AND member_id = ?`,
            jarId,
            memberId,
          )
          .toArray()[0];
        return row === undefined ? null : mapJarMemberRow(row);
      },

      saveJarMember(member: JarMember): void {
        sql.exec(
          `INSERT INTO jar_members (jar_id, member_id, role, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(jar_id, member_id) DO UPDATE SET
             role = excluded.role`,
          member.jarId,
          member.memberId,
          member.role,
          member.createdAt,
        );
      },

      deleteJarMember(jarId: string, memberId: MemberId): boolean {
        const existing = sql
          .exec<{ member_id: string }>(
            "SELECT member_id FROM jar_members WHERE jar_id = ? AND member_id = ?",
            jarId,
            memberId,
          )
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM jar_members WHERE jar_id = ? AND member_id = ?", jarId, memberId);
        return true;
      },

      swapJarOwnerAndEarner(jarId: string, nowMs: number): void {
        const row = sql
          .exec<{ owner_member_id: string; earner_member_id: string }>(
            "SELECT owner_member_id, earner_member_id FROM jars WHERE id = ?",
            jarId,
          )
          .toArray()[0];
        if (row === undefined) {
          return;
        }
        const nextOwner = row.earner_member_id;
        const nextEarner = row.owner_member_id;
        sql.exec(
          `UPDATE jars
           SET owner_member_id = ?, earner_member_id = ?, updated_at = ?
           WHERE id = ?`,
          nextOwner,
          nextEarner,
          nowMs,
          jarId,
        );
        sql.exec(
          "UPDATE jar_members SET role = 'earner' WHERE jar_id = ? AND member_id = ?",
          jarId,
          nextEarner,
        );
        sql.exec(
          "UPDATE jar_members SET role = 'owner' WHERE jar_id = ? AND member_id = ?",
          jarId,
          nextOwner,
        );
      },

      listPushSubscriptionsForMembers(
        memberIds: readonly MemberId[],
      ): readonly PushSubscriptionRecord[] {
        const uniqueIds = Array.from(new Set(memberIds));
        if (uniqueIds.length === 0) {
          return [];
        }
        const placeholders = uniqueIds.map(() => "?").join(", ");
        const rows = sql
          .exec<PushSubscriptionRow>(
            `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
                    quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
             FROM push_subscriptions
             WHERE member_id IN (${placeholders})
             ORDER BY created_at ASC`,
            ...uniqueIds,
          )
          .toArray();
        return rows.map(mapPushSubscriptionRow);
      },

      deletePushSubscriptionsForMember(memberId: MemberId): void {
        sql.exec("DELETE FROM push_subscriptions WHERE member_id = ?", memberId);
      },

      removeCoOrganizerMemberships(memberId: MemberId): void {
        sql.exec("DELETE FROM jar_members WHERE member_id = ? AND role = 'organizer'", memberId);
      },
    };
  }

  #createJarRepository(
    sql: SqlStorage,
    jarId: string,
    actorMemberId?: MemberId,
  ): HouseholdRepository {
    const resolveActorId = (fallbackSlot: MemberSlot): string => actorMemberId ?? fallbackSlot;

    return {
      get(): Household | null {
        const row = sql
          .exec<JarRow>(
            `SELECT id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
                    encrypted_profile, timezone, status, paused_at, pinned_reward_id,
                    version, created_at, updated_at
             FROM jars
             WHERE id = ?`,
            jarId,
          )
          .toArray()[0];
        if (row === undefined) {
          return null;
        }
        const encryptedProfile = v.parse(cipherEnvelopeSchema, JSON.parse(row.encrypted_profile));
        return Household.rehydrate({
          assignerSlot: assignerSlotForJar({
            ownerMemberId: row.owner_member_id,
            assignerSlot: parseMemberSlot(row.assigner_slot) ?? undefined,
          }),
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
        const existing = sql
          .exec<{ id: string }>("SELECT id FROM jars WHERE id = ?", jarId)
          .toArray()[0];

        if (existing === undefined) {
          const ownerMemberId = snapshot.assignerSlot;
          const earnerMemberId = otherMemberSlot(snapshot.assignerSlot);
          sql.exec(
            `INSERT INTO jars (
               id, owner_member_id, earner_member_id, assigner_slot, balance, key_fingerprint,
               encrypted_profile, timezone, status, paused_at, pinned_reward_id, version,
               created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
            jarId,
            ownerMemberId,
            earnerMemberId,
            snapshot.assignerSlot,
            snapshot.balance,
            snapshot.keyFingerprint,
            JSON.stringify(snapshot.encryptedProfile),
            snapshot.timezone,
            snapshot.pausedAt,
            snapshot.pinnedRewardId,
            snapshot.version,
            snapshot.updatedAt,
            snapshot.updatedAt,
          );
          sql.exec(
            `INSERT OR IGNORE INTO jar_members (jar_id, member_id, role, created_at)
             VALUES (?, ?, 'owner', ?), (?, ?, 'earner', ?)`,
            jarId,
            ownerMemberId,
            snapshot.updatedAt,
            jarId,
            earnerMemberId,
            snapshot.updatedAt,
          );
          return;
        }

        sql.exec(
          `UPDATE jars
           SET assigner_slot = ?,
               balance = ?,
               key_fingerprint = ?,
               encrypted_profile = ?,
               timezone = ?,
               paused_at = ?,
               pinned_reward_id = ?,
               version = ?,
               updated_at = ?
           WHERE id = ?`,
          snapshot.assignerSlot,
          snapshot.balance,
          snapshot.keyFingerprint,
          JSON.stringify(snapshot.encryptedProfile),
          snapshot.timezone,
          snapshot.pausedAt,
          snapshot.pinnedRewardId,
          snapshot.version,
          snapshot.updatedAt,
          jarId,
        );
      },

      appendActivity(entry: NewActivityEntry): ActivityEntry {
        const duplicate = sql
          .exec<{ id: string }>(
            "SELECT id FROM activity_entries WHERE jar_id = ? AND id = ?",
            jarId,
            entry.id,
          )
          .toArray();
        if (duplicate.length > 0) {
          throw new DomainError(
            "INVALID_STATE_TRANSITION",
            "An activity entry with this ID already exists.",
          );
        }
        const resolvedActorMemberId = entry.actorMemberId ?? resolveActorId(entry.actorSlot);
        const rows = sql
          .exec<ActivityEntryRow>(
            `INSERT INTO activity_entries (
               id, jar_id, entry_type, delta, balance_after, actor_slot, actor_member_id,
               ref_id, encrypted_meta, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             RETURNING seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                       ref_id, encrypted_meta, created_at`,
            entry.id,
            jarId,
            entry.entryType,
            entry.delta,
            entry.balanceAfter,
            entry.actorSlot,
            resolvedActorMemberId,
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
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                          ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE jar_id = ? AND seq < ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  jarId,
                  beforeSeq,
                  limit,
                )
                .toArray()
            : sql
                .exec<ActivityEntryRow>(
                  `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                          ref_id, encrypted_meta, created_at
                   FROM activity_entries
                   WHERE jar_id = ?
                   ORDER BY seq DESC
                   LIMIT ?`,
                  jarId,
                  limit,
                )
                .toArray();
        const reactionsByEntryId = loadReactionsByEntryIds(
          sql,
          jarId,
          rows.map((row) => row.id),
        );
        return rows.map((row) => mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []));
      },

      getActivityEntry(id: string): ActivityEntry | null {
        const rows = sql
          .exec<ActivityEntryRow>(
            `SELECT seq, id, entry_type, delta, balance_after, actor_slot, actor_member_id,
                    ref_id, encrypted_meta, created_at
             FROM activity_entries
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        if (row === undefined) {
          return null;
        }
        const reactionsByEntryId = loadReactionsByEntryIds(sql, jarId, [row.id]);
        return mapActivityRow(row, reactionsByEntryId.get(row.id) ?? []);
      },

      hasReversalForEntry(targetEntryId: string): boolean {
        const rows = sql
          .exec<{ id: string }>(
            `SELECT id
             FROM activity_entries
             WHERE jar_id = ? AND ref_id = ? AND entry_type IN ('bonus_awarded', 'points_deducted')
             LIMIT 1`,
            jarId,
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
        const memberId = resolveActorId(memberSlot);
        if (reaction === null) {
          sql.exec(
            `DELETE FROM activity_reactions
             WHERE jar_id = ? AND entry_id = ? AND member_id = ?`,
            jarId,
            entryId,
            memberId,
          );
          return;
        }
        sql.exec(
          `INSERT INTO activity_reactions (jar_id, entry_id, member_id, member_slot, reaction, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, entry_id, member_id) DO UPDATE SET
             member_slot = excluded.member_slot,
             reaction = excluded.reaction,
             updated_at = excluded.updated_at`,
          jarId,
          entryId,
          memberId,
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
                 WHERE jar_id = ?
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray()
          : sql
              .exec<QuestRow>(
                `SELECT id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
                        status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
                        pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
                 FROM quests
                 WHERE jar_id = ? AND status != 'archived'
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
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
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapQuestRow(row);
      },

      saveQuest(quest: Quest): void {
        const s = quest.toSnapshot();
        sql.exec(
          `INSERT INTO quests (
             id, jar_id, encrypted_payload, points, requires_approval, recurrence_type, recurrence_config,
             status, current_cycle_key, streak_count, last_completed_cycle, pending_submission_id,
             pending_note_enc, last_rejection_note_enc, last_approval_note_enc, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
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
          jarId,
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
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM quests WHERE jar_id = ?",
            jarId,
          )
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listHouseRules(): readonly HouseRule[] {
        const rows = sql
          .exec<HouseRuleRow>(
            `SELECT id, encrypted_payload, default_bonus_points, default_deduction_points,
                    sort_order, created_at, updated_at
             FROM house_rules
             WHERE jar_id = ?
             ORDER BY sort_order ASC, created_at ASC`,
            jarId,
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
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapHouseRuleRow(row);
      },

      saveHouseRule(rule: HouseRule): void {
        const s = rule.toSnapshot();
        sql.exec(
          `INSERT INTO house_rules (
             id, jar_id, encrypted_payload, default_bonus_points, default_deduction_points,
             sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             default_bonus_points = excluded.default_bonus_points,
             default_deduction_points = excluded.default_deduction_points,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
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
          .exec<{ id: string }>("SELECT id FROM house_rules WHERE id = ? AND jar_id = ?", id, jarId)
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM house_rules WHERE id = ? AND jar_id = ?", id, jarId);
        return true;
      },

      nextHouseRuleSortOrder(): number {
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM house_rules WHERE jar_id = ?",
            jarId,
          )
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
                 WHERE jar_id = ?
                 ORDER BY created_at DESC`,
                jarId,
              )
              .toArray()
          : sql
              .exec<MakeupRow>(
                `SELECT id, rule_id, encrypted_payload, points_restored, status,
                        pending_note_enc, last_feedback_note_enc, created_at, updated_at
                 FROM makeups
                 WHERE jar_id = ? AND status != 'cleared'
                 ORDER BY created_at ASC`,
                jarId,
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
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapMakeupRow(row);
      },

      saveMakeup(makeup: Makeup): void {
        const s = makeup.toSnapshot();
        sql.exec(
          `INSERT INTO makeups (
             id, jar_id, rule_id, encrypted_payload, points_restored, status,
             pending_note_enc, last_feedback_note_enc, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             rule_id = excluded.rule_id,
             encrypted_payload = excluded.encrypted_payload,
             points_restored = excluded.points_restored,
             status = excluded.status,
             pending_note_enc = excluded.pending_note_enc,
             last_feedback_note_enc = excluded.last_feedback_note_enc,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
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
                 WHERE jar_id = ?
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
              )
              .toArray()
          : sql
              .exec<RewardRow>(
                `SELECT id, encrypted_payload, cost, stock_remaining, cooldown_hours,
                        last_redeemed_at, active, sort_order, created_at, updated_at
                 FROM rewards
                 WHERE jar_id = ? AND active = 1
                 ORDER BY sort_order ASC, created_at ASC`,
                jarId,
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
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRewardRow(row);
      },

      saveReward(reward: Reward): void {
        const s = reward.toSnapshot();
        sql.exec(
          `INSERT INTO rewards (
             id, jar_id, encrypted_payload, cost, stock_remaining, cooldown_hours,
             last_redeemed_at, active, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             cost = excluded.cost,
             stock_remaining = excluded.stock_remaining,
             cooldown_hours = excluded.cooldown_hours,
             last_redeemed_at = excluded.last_redeemed_at,
             active = excluded.active,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`,
          s.id,
          jarId,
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
        const row = sql
          .exec<MaxSortRow>(
            "SELECT MAX(sort_order) AS max_sort FROM rewards WHERE jar_id = ?",
            jarId,
          )
          .one();
        return row.max_sort === null ? 1 : row.max_sort + 1;
      },

      listRedemptions(limit = 50): readonly Redemption[] {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
             FROM redemptions
             WHERE jar_id = ?
             ORDER BY created_at DESC
             LIMIT ?`,
            jarId,
            limit,
          )
          .toArray();
        return rows.map(mapRedemptionRow);
      },

      getRedemption(id: string): Redemption | null {
        const rows = sql
          .exec<RedemptionRow>(
            `SELECT id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
                    redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
             FROM redemptions
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapRedemptionRow(row);
      },

      saveRedemption(redemption: Redemption): void {
        const s = redemption.toSnapshot();
        const redeemedByMemberId = s.redeemedByMemberId ?? resolveActorId(s.redeemedBy);
        sql.exec(
          `INSERT INTO redemptions (
             id, jar_id, reward_id, encrypted_snapshot, cost, status, redeemed_by,
             redeemed_by_member_id, resolved_note_enc, created_at, resolved_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             status = excluded.status,
             resolved_note_enc = excluded.resolved_note_enc,
             resolved_at = excluded.resolved_at`,
          s.id,
          jarId,
          s.rewardId,
          JSON.stringify(s.encryptedSnapshot),
          s.cost,
          s.status,
          s.redeemedBy,
          redeemedByMemberId,
          s.resolvedNoteEnc === null ? null : JSON.stringify(s.resolvedNoteEnc),
          s.createdAt,
          s.resolvedAt,
        );
      },

      listCustomThemes(): CustomThemeSnapshot[] {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
             FROM custom_themes
             WHERE jar_id = ?
             ORDER BY created_at ASC, id ASC`,
            jarId,
          )
          .toArray();
        return rows.map(mapCustomThemeRow);
      },

      getCustomTheme(id: string): CustomThemeSnapshot | null {
        const rows = sql
          .exec<CustomThemeRow>(
            `SELECT id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
             FROM custom_themes
             WHERE id = ? AND jar_id = ?`,
            id,
            jarId,
          )
          .toArray();
        const row = rows[0];
        return row === undefined ? null : mapCustomThemeRow(row);
      },

      saveCustomTheme(theme: CustomThemeSnapshot): void {
        const createdByMemberId = theme.createdByMemberId ?? resolveActorId(theme.createdBy);
        sql.exec(
          `INSERT INTO custom_themes (
             id, jar_id, encrypted_payload, created_by, created_by_member_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(jar_id, id) DO UPDATE SET
             encrypted_payload = excluded.encrypted_payload,
             updated_at = excluded.updated_at`,
          theme.id,
          jarId,
          JSON.stringify(theme.encryptedPayload),
          theme.createdBy,
          createdByMemberId,
          theme.createdAt,
          theme.updatedAt,
        );
      },

      deleteCustomTheme(id: string): boolean {
        const existing = sql
          .exec<{ id: string }>(
            "SELECT id FROM custom_themes WHERE id = ? AND jar_id = ?",
            id,
            jarId,
          )
          .toArray();
        if (existing.length === 0) {
          return false;
        }
        sql.exec("DELETE FROM custom_themes WHERE id = ? AND jar_id = ?", id, jarId);
        return true;
      },

      listPushSubscriptions(memberId?: MemberId): readonly PushSubscriptionRecord[] {
        const rows =
          memberId !== undefined
            ? sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
                          quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
                   FROM push_subscriptions
                   WHERE member_id = ?
                   ORDER BY created_at ASC`,
                  memberId,
                )
                .toArray()
            : sql
                .exec<PushSubscriptionRow>(
                  `SELECT id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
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
             id, member_slot, member_id, endpoint, p256dh, auth, enabled_events, muted_jar_ids,
             quiet_start_minutes, quiet_end_minutes, timezone, created_at, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET
             member_slot = excluded.member_slot,
             member_id = excluded.member_id,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             enabled_events = excluded.enabled_events,
             muted_jar_ids = excluded.muted_jar_ids,
             quiet_start_minutes = excluded.quiet_start_minutes,
             quiet_end_minutes = excluded.quiet_end_minutes,
             timezone = excluded.timezone,
             last_seen_at = excluded.last_seen_at`,
          subscription.id,
          subscription.memberSlot,
          subscription.memberId,
          subscription.endpoint,
          subscription.p256dh,
          subscription.auth,
          JSON.stringify(subscription.enabledEvents),
          JSON.stringify(subscription.mutedJarIds),
          subscription.quietStartMinutes,
          subscription.quietEndMinutes,
          subscription.timezone,
          subscription.createdAt,
          subscription.lastSeenAt,
        );
      },

      deletePushSubscription(endpoint: string, memberId?: MemberId): void {
        if (memberId !== undefined) {
          sql.exec(
            `DELETE FROM push_subscriptions WHERE endpoint = ? AND member_id = ?`,
            endpoint,
            memberId,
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
             WHERE jar_id = ? AND member_slot = ? AND key = ?`,
            jarId,
            resolveActorId(actor),
            key,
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
          `INSERT OR IGNORE INTO idempotency_keys (jar_id, member_slot, key, status_code, response_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          jarId,
          resolveActorId(actor),
          key,
          0,
          responseJson,
          nowMs,
        );
      },

      pruneIdempotencyKeys(olderThanMs: number): void {
        sql.exec(`DELETE FROM idempotency_keys WHERE created_at < ?`, olderThanMs);
      },
    };
  }
}
