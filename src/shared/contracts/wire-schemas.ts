import * as v from "valibot";
import {
  ACTIVITY_REACTIONS,
  ACTIVITY_TYPES,
  type ActivityEntry,
  type ActivityReactionRecord,
} from "../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../domain/household/household";
import { MEMBER_SLOTS, type AuthenticatedMember } from "../domain/household/member-slot";
import {
  ALL_NOTIFICATION_EVENTS,
  type NotificationEventType,
  type PushSubscriptionRecord,
} from "../domain/notifications/notification-event";
import type { CipherEnvelope } from "../domain/privacy/cipher-envelope";
import { MAKEUP_STATUSES, type MakeupSnapshot } from "../domain/makeups/makeup";
import { QUEST_STATUSES, type QuestSnapshot } from "../domain/quests/quest";
import type { RecurrenceSchedule, WeekdayNumber } from "../domain/quests/recurrence";
import { REDEMPTION_STATUSES, type RedemptionSnapshot } from "../domain/rewards/redemption";
import type { RewardSnapshot } from "../domain/rewards/reward";
import type { HouseRuleSnapshot } from "../domain/rules/house-rule";
import {
  JAR_ROLES,
  JAR_STATUSES,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
  type JarSummary,
} from "../domain/jars/jar";
import type { CustomThemeSnapshot } from "../domain/themes/custom-theme";

const memberSlotSchema = v.picklist(MEMBER_SLOTS);
const jarRoleSchema = v.picklist(JAR_ROLES);
const jarStatusSchema = v.picklist(JAR_STATUSES);
const activityTypeSchema = v.picklist(ACTIVITY_TYPES);
export const activityReactionSchema = v.picklist(ACTIVITY_REACTIONS);
const questStatusSchema = v.picklist(QUEST_STATUSES);
const makeupStatusSchema = v.picklist(MAKEUP_STATUSES);
const redemptionStatusSchema = v.picklist(REDEMPTION_STATUSES);
const notificationEventSchema =
  v.picklist<readonly NotificationEventType[]>(ALL_NOTIFICATION_EVENTS);
const weekdayNumberSchema = v.picklist<readonly WeekdayNumber[]>([0, 1, 2, 3, 4, 5, 6]);

export const cipherEnvelopeSchema: v.GenericSchema<CipherEnvelope> = v.object({
  v: v.literal(1),
  iv: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  ct: v.pipe(v.string(), v.minLength(1), v.maxLength(16_384)),
});

export const recurrenceScheduleSchema: v.GenericSchema<RecurrenceSchedule> = v.variant("type", [
  v.object({ type: v.literal("none") }),
  v.object({ type: v.literal("daily") }),
  v.object({
    type: v.literal("weekdays"),
    days: v.pipe(v.array(weekdayNumberSchema), v.minLength(1), v.maxLength(7)),
  }),
  v.object({ type: v.literal("weekly"), dayOfWeek: weekdayNumberSchema }),
  v.object({
    type: v.literal("interval"),
    everyDays: v.pipe(v.number(), v.integer(), v.minValue(2), v.maxValue(365)),
    anchorDate: v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/)),
  }),
]);

export const authenticatedMemberSchema: v.GenericSchema<AuthenticatedMember> = v.object({
  slot: memberSlotSchema,
  devMode: v.boolean(),
  memberId: v.exactOptional(v.string()),
  email: v.exactOptional(v.string()),
  isAdmin: v.exactOptional(v.boolean()),
  canCreateJars: v.exactOptional(v.boolean()),
});

const householdSnapshotSchema: v.GenericSchema<HouseholdSnapshot> = v.object({
  assignerSlot: memberSlotSchema,
  balance: v.number(),
  keyFingerprint: v.string(),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.string(),
  pausedAt: v.nullable(v.number()),
  pinnedRewardId: v.nullable(v.string()),
  version: v.number(),
  updatedAt: v.number(),
});

export const householdStateDtoSchema = v.variant("initialized", [
  v.object({ initialized: v.literal(false) }),
  v.object({ initialized: v.literal(true), household: householdSnapshotSchema }),
]);

export const activityReactionRecordSchema: v.GenericSchema<ActivityReactionRecord> = v.object({
  memberSlot: memberSlotSchema,
  memberId: v.exactOptional(v.string()),
  reaction: activityReactionSchema,
  updatedAt: v.number(),
});

export const activityEntrySchema: v.GenericSchema<ActivityEntry> = v.object({
  seq: v.number(),
  id: v.string(),
  entryType: activityTypeSchema,
  delta: v.number(),
  balanceAfter: v.number(),
  actorSlot: memberSlotSchema,
  actorMemberId: v.exactOptional(v.string()),
  refId: v.nullable(v.string()),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
  reactions: v.array(activityReactionRecordSchema),
});

export const setActivityReactionResponseSchema = v.object({
  entry: activityEntrySchema,
  version: v.number(),
});

export const activityPageDtoSchema = v.object({
  entries: v.array(activityEntrySchema),
  hasMore: v.boolean(),
});

export const swapRolesResponseSchema = v.object({
  household: householdSnapshotSchema,
  entries: v.array(activityEntrySchema),
});

export const adjustPointsResponseSchema = v.object({
  household: householdSnapshotSchema,
  entry: activityEntrySchema,
});

const questSnapshotSchema: v.GenericSchema<QuestSnapshot> = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  points: v.number(),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
  status: questStatusSchema,
  currentCycleKey: v.string(),
  streakCount: v.number(),
  lastCompletedCycle: v.nullable(v.string()),
  pendingSubmissionId: v.nullable(v.string()),
  pendingNoteEnc: v.nullable(cipherEnvelopeSchema),
  lastRejectionNoteEnc: v.nullable(cipherEnvelopeSchema),
  lastApprovalNoteEnc: v.nullable(cipherEnvelopeSchema),
  sortOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export const questListDtoSchema = v.object({
  quests: v.array(questSnapshotSchema),
});

export const questMutationDtoSchema = v.object({
  quest: questSnapshotSchema,
  version: v.number(),
});

export const questActionResponseSchema = v.object({
  household: householdSnapshotSchema,
  quest: questSnapshotSchema,
  entry: v.nullable(activityEntrySchema),
});

const rewardSnapshotSchema: v.GenericSchema<RewardSnapshot> = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.number(),
  stockRemaining: v.nullable(v.number()),
  cooldownHours: v.nullable(v.number()),
  lastRedeemedAt: v.nullable(v.number()),
  active: v.boolean(),
  sortOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

const redemptionSnapshotSchema: v.GenericSchema<RedemptionSnapshot> = v.object({
  id: v.string(),
  rewardId: v.string(),
  encryptedSnapshot: cipherEnvelopeSchema,
  cost: v.number(),
  status: redemptionStatusSchema,
  redeemedBy: memberSlotSchema,
  redeemedByMemberId: v.exactOptional(v.string()),
  resolvedNoteEnc: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
  resolvedAt: v.nullable(v.number()),
});

export const shopDtoSchema = v.object({
  rewards: v.array(rewardSnapshotSchema),
  redemptions: v.array(redemptionSnapshotSchema),
});

export const rewardMutationDtoSchema = v.object({
  reward: rewardSnapshotSchema,
  version: v.number(),
});

export const redemptionActionResponseSchema = v.object({
  household: householdSnapshotSchema,
  reward: v.nullable(rewardSnapshotSchema),
  redemption: redemptionSnapshotSchema,
  entry: v.nullable(activityEntrySchema),
});

export const pushConfigDtoSchema = v.object({
  vapidPublicKey: v.nullable(v.string()),
  configured: v.boolean(),
});

export const pushSubscriptionSchema: v.GenericSchema<PushSubscriptionRecord> = v.object({
  id: v.string(),
  memberSlot: memberSlotSchema,
  memberId: v.string(),
  endpoint: v.string(),
  p256dh: v.string(),
  auth: v.string(),
  enabledEvents: v.array(notificationEventSchema),
  mutedJarIds: v.array(v.string()),
  quietStartMinutes: v.nullable(v.number()),
  quietEndMinutes: v.nullable(v.number()),
  timezone: v.nullable(v.string()),
  createdAt: v.number(),
  lastSeenAt: v.number(),
});

export const pushSubscriptionListDtoSchema = v.object({
  subscriptions: v.array(pushSubscriptionSchema),
});

export const pushDispatchResultSchema = v.object({
  sent: v.number(),
  pruned: v.number(),
  skipped: v.number(),
});

export const apiErrorBodySchema = v.object({
  error: v.string(),
  message: v.string(),
});

export const initializeHouseholdBodySchema = v.object({
  assignerSlot: memberSlotSchema,
  keyFingerprint: v.pipe(v.string(), v.regex(/^[0-9a-f]{32}$/)),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

export const updateProfileBodySchema = v.object({
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
});

export const setPauseModeBodySchema = v.object({
  paused: v.boolean(),
});

export const setPinnedRewardBodySchema = v.object({
  rewardId: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
});

export const swapRolesBodySchema = v.object({
  balanceMode: v.picklist(["keep", "reset"]),
  resetEntryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  swapEntryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

export const adjustPointsBodySchema = v.object({
  kind: v.picklist(["bonus", "deduction"]),
  amount: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
});

export const reverseAdjustmentBodySchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
});

export const setActivityReactionBodySchema = v.object({
  reaction: v.nullable(activityReactionSchema),
});

export const createQuestBodySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
  points: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
});

export const updateQuestBodySchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
  points: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  requiresApproval: v.boolean(),
  recurrence: recurrenceScheduleSchema,
});

export const completeQuestBodySchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  submissionId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedNote: v.nullable(cipherEnvelopeSchema),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

export const approveQuestBodySchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedApprovalNote: v.optional(v.nullable(cipherEnvelopeSchema)),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

export const rejectQuestBodySchema = v.object({
  encryptedRejectionNote: v.nullable(cipherEnvelopeSchema),
});

export const createRewardBodySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  stockRemaining: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000))),
  cooldownHours: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(720))),
});

export const updateRewardBodySchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  stockRemaining: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000))),
  cooldownHours: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(720))),
  active: v.boolean(),
});

export const redeemRewardBodySchema = v.object({
  redemptionId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedSnapshot: cipherEnvelopeSchema,
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

export const fulfillRedemptionBodySchema = v.object({
  encryptedResolvedNote: v.nullable(cipherEnvelopeSchema),
});

export const refundRedemptionBodySchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedResolvedNote: v.nullable(cipherEnvelopeSchema),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

const quietMinutesSchema = v.nullable(
  v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1439)),
);

export const registerPushSubscriptionBodySchema = v.object({
  endpoint: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  p256dh: v.pipe(v.string(), v.minLength(1), v.maxLength(512)),
  auth: v.pipe(v.string(), v.minLength(1), v.maxLength(256)),
  enabledEvents: v.array(notificationEventSchema),
  mutedJarIds: v.optional(
    v.pipe(v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(64))), v.maxLength(100)),
    [],
  ),
  quietStartMinutes: v.optional(quietMinutesSchema),
  quietEndMinutes: v.optional(quietMinutesSchema),
  timezone: v.optional(v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(64)))),
});

export const unregisterPushSubscriptionBodySchema = v.object({
  endpoint: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
});

export const notifyPushBodySchema = v.object({
  eventId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  eventType: notificationEventSchema,
  encryptedEnvelope: cipherEnvelopeSchema,
});

const houseRuleSnapshotSchema: v.GenericSchema<HouseRuleSnapshot> = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  defaultBonusPoints: v.nullable(v.number()),
  defaultDeductionPoints: v.nullable(v.number()),
  sortOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export const houseRuleListDtoSchema = v.object({
  rules: v.array(houseRuleSnapshotSchema),
});

export const houseRuleMutationDtoSchema = v.object({
  rule: houseRuleSnapshotSchema,
  version: v.number(),
});

export const deleteHouseRuleDtoSchema = v.object({
  deleted: v.boolean(),
  version: v.number(),
});

export const createHouseRuleBodySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
  defaultBonusPoints: v.nullable(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  ),
  defaultDeductionPoints: v.nullable(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  ),
});

export const updateHouseRuleBodySchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
  defaultBonusPoints: v.nullable(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  ),
  defaultDeductionPoints: v.nullable(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
  ),
});

const makeupSnapshotSchema: v.GenericSchema<MakeupSnapshot> = v.object({
  id: v.string(),
  ruleId: v.nullable(v.string()),
  encryptedPayload: cipherEnvelopeSchema,
  pointsRestored: v.number(),
  status: makeupStatusSchema,
  pendingNoteEnc: v.nullable(cipherEnvelopeSchema),
  lastFeedbackNoteEnc: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export const makeupListDtoSchema = v.object({
  makeups: v.array(makeupSnapshotSchema),
});

export const makeupMutationDtoSchema = v.object({
  makeup: makeupSnapshotSchema,
  version: v.number(),
});

export const makeupActionResponseSchema = v.object({
  household: householdSnapshotSchema,
  makeup: makeupSnapshotSchema,
  entry: v.nullable(activityEntrySchema),
});

export const createMakeupBodySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  ruleId: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
  encryptedPayload: cipherEnvelopeSchema,
  pointsRestored: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1_000_000)),
});

export const submitMakeupBodySchema = v.object({
  encryptedNote: v.nullable(cipherEnvelopeSchema),
});

export const signOffMakeupBodySchema = v.object({
  entryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
});

export const sendBackMakeupBodySchema = v.object({
  encryptedFeedbackNote: v.nullable(cipherEnvelopeSchema),
});

const customThemeSnapshotSchema: v.GenericSchema<CustomThemeSnapshot> = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  createdBy: memberSlotSchema,
  createdByMemberId: v.exactOptional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export const customThemeListDtoSchema = v.object({
  themes: v.array(customThemeSnapshotSchema),
});

export const customThemeMutationDtoSchema = v.object({
  theme: customThemeSnapshotSchema,
  version: v.number(),
});

export const deleteCustomThemeDtoSchema = v.object({
  deleted: v.boolean(),
  version: v.number(),
});

export const createCustomThemeBodySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  encryptedPayload: cipherEnvelopeSchema,
});

export const updateCustomThemeBodySchema = v.object({
  encryptedPayload: cipherEnvelopeSchema,
});

export const syncStateDtoSchema = v.variant("initialized", [
  v.object({ initialized: v.literal(false) }),
  v.object({
    initialized: v.literal(true),
    household: householdSnapshotSchema,
    quests: v.array(questSnapshotSchema),
    rules: v.array(houseRuleSnapshotSchema),
    makeups: v.array(makeupSnapshotSchema),
    rewards: v.array(rewardSnapshotSchema),
    redemptions: v.array(redemptionSnapshotSchema),
    themes: v.array(customThemeSnapshotSchema),
    activity: activityPageDtoSchema,
  }),
]);

export type SyncStateDto = v.InferOutput<typeof syncStateDtoSchema>;

export const instanceMemberSchema: v.GenericSchema<InstanceMember> = v.object({
  id: v.string(),
  email: v.string(),
  isAdmin: v.boolean(),
  canCreateJars: v.boolean(),
  invitedBy: v.nullable(v.string()),
  createdAt: v.number(),
  revokedAt: v.nullable(v.number()),
});

export const jarMemberSchema: v.GenericSchema<JarMember> = v.object({
  jarId: v.string(),
  memberId: v.string(),
  role: jarRoleSchema,
  createdAt: v.number(),
});

export const jarSnapshotSchema: v.GenericSchema<JarSnapshot> = v.object({
  id: v.string(),
  ownerMemberId: v.string(),
  earnerMemberId: v.string(),
  balance: v.number(),
  keyFingerprint: v.string(),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.string(),
  status: jarStatusSchema,
  pausedAt: v.nullable(v.number()),
  pinnedRewardId: v.nullable(v.string()),
  version: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export const jarSummarySchema: v.GenericSchema<JarSummary> = v.object({
  jar: jarSnapshotSchema,
  role: jarRoleSchema,
  members: v.array(jarMemberSchema),
  pendingApprovalsCount: v.number(),
});

export const jarSyncStateDtoSchema = v.object({
  initialized: v.literal(true),
  jar: jarSnapshotSchema,
  role: jarRoleSchema,
  members: v.array(jarMemberSchema),
  household: householdSnapshotSchema,
  quests: v.array(questSnapshotSchema),
  rules: v.array(houseRuleSnapshotSchema),
  makeups: v.array(makeupSnapshotSchema),
  rewards: v.array(rewardSnapshotSchema),
  redemptions: v.array(redemptionSnapshotSchema),
  themes: v.array(customThemeSnapshotSchema),
  activity: activityPageDtoSchema,
});

export type JarSyncStateDto = v.InferOutput<typeof jarSyncStateDtoSchema>;

export const inviteMemberBodySchema = v.object({
  email: v.pipe(v.string(), v.minLength(3), v.maxLength(254)),
  canCreateJars: v.exactOptional(v.boolean()),
});

export const updateMemberBodySchema = v.object({
  canCreateJars: v.boolean(),
});

export const createJarBodySchema = v.object({
  id: v.exactOptional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
  earnerMemberId: v.exactOptional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
  earnerEmail: v.exactOptional(v.pipe(v.string(), v.minLength(3), v.maxLength(254))),
  coOrganizerIds: v.exactOptional(
    v.pipe(v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(64))), v.maxLength(20)),
  ),
  keyFingerprint: v.pipe(v.string(), v.regex(/^[0-9a-f]{32}$/)),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

export const archiveJarBodySchema = v.object({
  archived: v.boolean(),
});

export const addJarMemberBodySchema = v.object({
  memberId: v.exactOptional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
  email: v.exactOptional(v.pipe(v.string(), v.minLength(3), v.maxLength(254))),
});

export const memberListDtoSchema = v.object({
  members: v.array(instanceMemberSchema),
});

export const memberMutationDtoSchema = v.object({
  member: instanceMemberSchema,
});

export const jarListDtoSchema = v.object({
  jars: v.array(jarSummarySchema),
});

export const jarMutationDtoSchema = v.object({
  jar: jarSnapshotSchema,
});

export const deleteJarDtoSchema = v.object({
  deleted: v.boolean(),
  jarId: v.string(),
});

export const addJarMemberDtoSchema = v.object({
  member: jarMemberSchema,
  members: v.array(jarMemberSchema),
  version: v.number(),
});

export const removeJarMemberDtoSchema = v.object({
  removed: v.boolean(),
  members: v.array(jarMemberSchema),
  version: v.number(),
});

export const WS_CLOSE_MEMBERSHIP_REVOKED = 4003;

export type LiveSyncEvent =
  | { readonly type: "jar_updated"; readonly jarId: string; readonly version: number }
  | { readonly type: "membership_updated" }
  | { readonly type: "state_updated"; readonly version: number; readonly jarId?: string };

const wsJarUpdatedEventSchema = v.object({
  type: v.literal("jar_updated"),
  jarId: v.pipe(v.string(), v.minLength(1)),
  version: v.number(),
});

const wsMembershipUpdatedEventSchema = v.object({
  type: v.literal("membership_updated"),
});

const wsLegacyStateUpdatedEventSchema = v.object({
  type: v.literal("state_updated"),
  version: v.number(),
  jarId: v.exactOptional(v.string()),
});

const wsLiveSyncEventSchema = v.variant("type", [
  wsJarUpdatedEventSchema,
  wsMembershipUpdatedEventSchema,
  wsLegacyStateUpdatedEventSchema,
]);

export function parseLiveSyncEvent(raw: string): LiveSyncEvent | null {
  try {
    const parsed = v.safeParse(wsLiveSyncEventSchema, JSON.parse(raw));
    if (!parsed.success) {
      return null;
    }
    const output = parsed.output;
    if (output.type === "jar_updated") {
      return { type: "jar_updated", jarId: output.jarId, version: output.version };
    }
    if (output.type === "membership_updated") {
      return { type: "membership_updated" };
    }
    return output.jarId !== undefined
      ? { type: "state_updated", version: output.version, jarId: output.jarId }
      : { type: "state_updated", version: output.version };
  } catch (_error) {
    return null;
  }
}
