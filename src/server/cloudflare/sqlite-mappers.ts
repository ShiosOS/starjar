import * as v from "valibot";
import {
  cipherEnvelopeSchema,
  recurrenceScheduleSchema,
} from "../../shared/contracts/wire-schemas";
import {
  parseActivityReaction,
  parseActivityType,
  type ActivityEntry,
  type ActivityReactionRecord,
} from "../../shared/domain/activity/activity-entry";
import { parseMemberSlot } from "../../shared/domain/household/member-slot";
import {
  assignerSlotForJar,
  parseJarRole,
  parseJarStatus,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
} from "../../shared/domain/jars/jar";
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

export interface MemberRow extends Record<string, SqlStorageValue> {
  id: string;
  email: string;
  is_admin: number;
  can_create_jars: number;
  invited_by: string | null;
  created_at: number;
  revoked_at: number | null;
}

export interface JarRow extends Record<string, SqlStorageValue> {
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

export interface JarMemberRow extends Record<string, SqlStorageValue> {
  jar_id: string;
  member_id: string;
  role: string;
  created_at: number;
}

export interface JarWithRoleRow extends JarRow {
  caller_role: string;
}

export interface CountRow extends Record<string, SqlStorageValue> {
  count: number;
}

export interface ActivityEntryRow extends Record<string, SqlStorageValue> {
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

export interface QuestRow extends Record<string, SqlStorageValue> {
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

export interface HouseRuleRow extends Record<string, SqlStorageValue> {
  id: string;
  encrypted_payload: string;
  default_bonus_points: number | null;
  default_deduction_points: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface RewardRow extends Record<string, SqlStorageValue> {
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

export interface RedemptionRow extends Record<string, SqlStorageValue> {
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

export interface MaxSortRow extends Record<string, SqlStorageValue> {
  max_sort: number | null;
}

export interface IdempotencyRow extends Record<string, SqlStorageValue> {
  status_code: number;
  response_json: string;
}

export interface PushSubscriptionRow extends Record<string, SqlStorageValue> {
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

export interface CustomThemeRow extends Record<string, SqlStorageValue> {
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

export function mapMemberRow(row: MemberRow): InstanceMember {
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

export function mapJarRow(row: JarRow): JarSnapshot {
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

export function mapJarMemberRow(row: JarMemberRow): JarMember {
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

export function loadReactionsByEntryIds(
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

export function mapActivityRow(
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

export function mapQuestRow(row: QuestRow): Quest {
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

export function mapHouseRuleRow(row: HouseRuleRow): HouseRule {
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

export function mapRewardRow(row: RewardRow): Reward {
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

export function mapRedemptionRow(row: RedemptionRow): Redemption {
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

export function mapPushSubscriptionRow(row: PushSubscriptionRow): PushSubscriptionRecord {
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

export function mapCustomThemeRow(row: CustomThemeRow): CustomThemeSnapshot {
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
