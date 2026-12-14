import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import {
  DEFAULT_QUICK_NOTE_PRESETS,
  Household,
  type HouseholdProfile,
  type HouseholdSnapshot,
} from "../../shared/domain/household/household";
import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import {
  createJarSnapshot,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarMember,
  type JarSnapshot,
} from "../../shared/domain/jars/jar";
import { Quest, type QuestSnapshot } from "../../shared/domain/quests/quest";
import { computeLocalDateKey } from "../../shared/domain/quests/recurrence";
import type { RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import { Reward, type RewardSnapshot } from "../../shared/domain/rewards/reward";
import { HouseRule, type HouseRuleSnapshot } from "../../shared/domain/rules/house-rule";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";
import { jarKeyScopeFor } from "../application/controller-types";
import type { CipherPort } from "../application/ports";
import {
  activityMetaAad,
  profileAad,
  questPayloadAad,
  rewardPayloadAad,
  rulePayloadAad,
} from "../application/workspace-codec";

const MS_PER_DAY = 86_400_000;

const DEMO_ALEX_ID = "member-alex";
const DEMO_SAM_ID = "member-sam";
const DEMO_RILEY_ID = "member-riley";
const DEMO_RILEY_JAR_ID = "jar-riley";

export interface DemoJarState {
  jar: JarSnapshot;
  household: HouseholdSnapshot;
  members: JarMember[];
  quests: QuestSnapshot[];
  rules: HouseRuleSnapshot[];
  rewards: RewardSnapshot[];
  redemptions: RedemptionSnapshot[];
  themes: CustomThemeSnapshot[];
  activity: ActivityEntry[];
  nextSeq: number;
  readonly idempotency: Map<string, string>;
}

export interface DemoSeedResult {
  readonly members: Map<string, InstanceMember>;
  readonly jars: Map<string, DemoJarState>;
  readonly keys: Map<string, Uint8Array>;
}

export function demoAuthMemberForSlot(slot: "member_a" | "member_b"): AuthenticatedMember {
  if (slot === "member_a") {
    return {
      slot: "member_a",
      devMode: true,
      memberId: DEMO_ALEX_ID,
      email: "alex@example.com",
      isAdmin: true,
      canCreateJars: true,
    };
  }
  return {
    slot: "member_b",
    devMode: true,
    memberId: DEMO_SAM_ID,
    email: "sam@example.com",
    isAdmin: false,
    canCreateJars: false,
  };
}

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch (_error) {
    return "UTC";
  }
}

export async function createInitialDemoState(input: {
  readonly cipher: CipherPort;
  readonly nowMs: number;
}): Promise<DemoSeedResult> {
  const { cipher, nowMs } = input;
  const tz = defaultTimezone();
  const alexAuth = demoAuthMemberForSlot("member_a");
  const samAuth = demoAuthMemberForSlot("member_b");

  const members = new Map<string, InstanceMember>([
    [
      DEMO_ALEX_ID,
      {
        id: DEMO_ALEX_ID,
        email: "alex@example.com",
        isAdmin: true,
        canCreateJars: true,
        invitedBy: null,
        createdAt: nowMs - 14 * MS_PER_DAY,
        revokedAt: null,
      },
    ],
    [
      DEMO_SAM_ID,
      {
        id: DEMO_SAM_ID,
        email: "sam@example.com",
        isAdmin: false,
        canCreateJars: false,
        invitedBy: DEMO_ALEX_ID,
        createdAt: nowMs - 14 * MS_PER_DAY,
        revokedAt: null,
      },
    ],
    [
      DEMO_RILEY_ID,
      {
        id: DEMO_RILEY_ID,
        email: "riley@example.com",
        isAdmin: false,
        canCreateJars: false,
        invitedBy: DEMO_ALEX_ID,
        createdAt: nowMs - 7 * MS_PER_DAY,
        revokedAt: null,
      },
    ],
  ]);

  const primaryKey = cipher.generateRawKey();
  const primaryFingerprint = await cipher.computeFingerprint(primaryKey);
  const primaryProfile: HouseholdProfile = {
    memberAName: "Alex",
    memberBName: "Sam",
    assignerRoleLabel: "Organizer",
    earnerRoleLabel: "Earner",
    currencyName: "Points",
    currencyEmoji: "🏡",
    quickNotes: DEFAULT_QUICK_NOTE_PRESETS,
  };
  const primaryProfileEnc = await cipher.encryptJson(
    primaryKey,
    profileAad(PRIMARY_JAR_ID),
    primaryProfile,
  );
  const primaryHh = Household.initialize({
    assignerSlot: "member_a",
    keyFingerprint: primaryFingerprint,
    encryptedProfile: primaryProfileEnc,
    timezone: tz,
    nowMs: nowMs - 10 * MS_PER_DAY,
  });

  const utilitiesMeta = await cipher.encryptJson(
    primaryKey,
    activityMetaAad("entry-seed-1", PRIMARY_JAR_ID),
    { note: "Covered utilities setup this month" },
  );
  const utilitiesNew = primaryHh.adjustPoints({
    actor: "member_a",
    kind: "bonus",
    amount: 20,
    entryId: "entry-seed-1",
    encryptedMeta: utilitiesMeta,
    nowMs: nowMs - 2 * MS_PER_DAY,
  });

  const pantryMeta = await cipher.encryptJson(
    primaryKey,
    activityMetaAad("entry-seed-2", PRIMARY_JAR_ID),
    { note: "Restock kitchen essentials (+15)" },
  );
  const pantryNew = primaryHh.creditQuestPoints({
    actor: "member_b",
    entryType: "quest_completed",
    points: 15,
    questId: "quest-pantry",
    entryId: "entry-seed-2",
    encryptedMeta: pantryMeta,
    nowMs: nowMs - MS_PER_DAY,
  });

  const yesterdayKey = computeLocalDateKey(nowMs - MS_PER_DAY, tz);

  const stovetopQuest = Quest.create({
    id: "quest-stovetop",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      questPayloadAad("quest-stovetop", PRIMARY_JAR_ID),
      {
        title: "Clean the stovetop",
        description: "Wipe grates and backsplash after cooking",
      },
    ),
    points: 10,
    requiresApproval: false,
    recurrence: { type: "none" },
    timezone: tz,
    sortOrder: 0,
    nowMs: nowMs - 3 * MS_PER_DAY,
  }).toSnapshot();

  const compostCreated = Quest.create({
    id: "quest-compost",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      questPayloadAad("quest-compost", PRIMARY_JAR_ID),
      {
        title: "Take out compost",
        description: "Rinse the bin and swap the liner",
      },
    ),
    points: 5,
    requiresApproval: false,
    recurrence: { type: "daily" },
    timezone: tz,
    sortOrder: 1,
    nowMs: nowMs - 5 * MS_PER_DAY,
  }).toSnapshot();
  const compostQuest: QuestSnapshot = {
    ...compostCreated,
    streakCount: 4,
    lastCompletedCycle: yesterdayKey,
  };

  const vacuumQuest = Quest.create({
    id: "quest-vacuum",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      questPayloadAad("quest-vacuum", PRIMARY_JAR_ID),
      {
        title: "Vacuum living room",
        description: "Run under the sofa and shake out the rug",
      },
    ),
    points: 15,
    requiresApproval: true,
    recurrence: { type: "weekly", dayOfWeek: 0 },
    timezone: tz,
    sortOrder: 2,
    nowMs: nowMs - 4 * MS_PER_DAY,
  }).toSnapshot();

  const dishesRule = HouseRule.create({
    id: "rule-dishes",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      rulePayloadAad("rule-dishes", PRIMARY_JAR_ID),
      {
        title: "Dishes rinsed before bed",
        detail: "Keep the sink clear for morning coffee",
      },
    ),
    defaultBonusPoints: 5,
    defaultDeductionPoints: 3,
    sortOrder: 0,
    nowMs: nowMs - 6 * MS_PER_DAY,
  }).toSnapshot();

  const quietRule = HouseRule.create({
    id: "rule-quiet",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      rulePayloadAad("rule-quiet", PRIMARY_JAR_ID),
      {
        title: "Quiet hours after 11pm",
        detail: "Headphones on in shared rooms on weeknights",
      },
    ),
    defaultBonusPoints: 5,
    defaultDeductionPoints: 5,
    sortOrder: 1,
    nowMs: nowMs - 6 * MS_PER_DAY,
  }).toSnapshot();

  const takeoutReward = Reward.create({
    id: "reward-takeout",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      rewardPayloadAad("reward-takeout", PRIMARY_JAR_ID),
      {
        title: "Dinner takeout on me",
        description: "Pick the spot for Friday night",
      },
    ),
    cost: 30,
    stockRemaining: null,
    cooldownHours: null,
    sortOrder: 0,
    nowMs: nowMs - 5 * MS_PER_DAY,
  }).toSnapshot();

  const bathroomReward = Reward.create({
    id: "reward-bathroom",
    encryptedPayload: await cipher.encryptJson(
      primaryKey,
      rewardPayloadAad("reward-bathroom", PRIMARY_JAR_ID),
      {
        title: "Skip bathroom cleaning week",
        description: "Trade your Sunday bathroom turn",
      },
    ),
    cost: 50,
    stockRemaining: null,
    cooldownHours: null,
    sortOrder: 1,
    nowMs: nowMs - 5 * MS_PER_DAY,
  }).toSnapshot();

  primaryHh.setPinnedReward(takeoutReward.id, nowMs - MS_PER_DAY);
  const primaryHhSnap = primaryHh.toSnapshot();

  const primaryJar: DemoJarState = {
    jar: {
      ...createJarSnapshot({
        id: PRIMARY_JAR_ID,
        ownerMemberId: DEMO_ALEX_ID,
        earnerMemberId: DEMO_SAM_ID,
        assignerSlot: primaryHhSnap.assignerSlot,
        keyFingerprint: primaryFingerprint,
        encryptedProfile: primaryHhSnap.encryptedProfile,
        timezone: tz,
        nowMs: nowMs - 10 * MS_PER_DAY,
      }),
      balance: primaryHhSnap.balance,
      pinnedRewardId: primaryHhSnap.pinnedRewardId,
      version: primaryHhSnap.version,
      updatedAt: primaryHhSnap.updatedAt,
    },
    household: primaryHhSnap,
    members: [
      {
        jarId: PRIMARY_JAR_ID,
        memberId: DEMO_ALEX_ID,
        role: "owner",
        createdAt: nowMs - 10 * MS_PER_DAY,
      },
      {
        jarId: PRIMARY_JAR_ID,
        memberId: DEMO_SAM_ID,
        role: "earner",
        createdAt: nowMs - 10 * MS_PER_DAY,
      },
    ],
    quests: [stovetopQuest, compostQuest, vacuumQuest],
    rules: [dishesRule, quietRule],
    rewards: [takeoutReward, bathroomReward],
    redemptions: [],
    themes: [],
    activity: [
      { ...pantryNew, seq: 2, actorMemberId: DEMO_SAM_ID, reactions: [] },
      { ...utilitiesNew, seq: 1, actorMemberId: DEMO_ALEX_ID, reactions: [] },
    ],
    nextSeq: 3,
    idempotency: new Map(),
  };

  const rileyKey = cipher.generateRawKey();
  const rileyFingerprint = await cipher.computeFingerprint(rileyKey);
  const rileyProfile: HouseholdProfile = {
    memberAName: "Alex",
    memberBName: "Riley",
    assignerRoleLabel: "Organizer",
    earnerRoleLabel: "Earner",
    currencyName: "Points",
    currencyEmoji: "🏡",
    quickNotes: DEFAULT_QUICK_NOTE_PRESETS,
  };
  const rileyProfileEnc = await cipher.encryptJson(
    rileyKey,
    profileAad(DEMO_RILEY_JAR_ID),
    rileyProfile,
  );
  const rileyHh = Household.initialize({
    assignerSlot: "member_a",
    keyFingerprint: rileyFingerprint,
    encryptedProfile: rileyProfileEnc,
    timezone: tz,
    nowMs: nowMs - 6 * MS_PER_DAY,
  });

  const internetMeta = await cipher.encryptJson(
    rileyKey,
    activityMetaAad("entry-riley-1", DEMO_RILEY_JAR_ID),
    { note: "Split internet bill" },
  );
  const internetNew = rileyHh.adjustPoints({
    actor: "member_a",
    kind: "bonus",
    amount: 15,
    entryId: "entry-riley-1",
    encryptedMeta: internetMeta,
    nowMs: nowMs - MS_PER_DAY,
  });

  const plantsQuest = Quest.create({
    id: "quest-plants",
    encryptedPayload: await cipher.encryptJson(
      rileyKey,
      questPayloadAad("quest-plants", DEMO_RILEY_JAR_ID),
      {
        title: "Water balcony plants",
        description: "Check soil moisture in the planter boxes",
      },
    ),
    points: 5,
    requiresApproval: false,
    recurrence: { type: "daily" },
    timezone: tz,
    sortOrder: 0,
    nowMs: nowMs - 4 * MS_PER_DAY,
  }).toSnapshot();

  const packagesRule = HouseRule.create({
    id: "rule-packages",
    encryptedPayload: await cipher.encryptJson(
      rileyKey,
      rulePayloadAad("rule-packages", DEMO_RILEY_JAR_ID),
      {
        title: "Bring in packages",
        detail: "Bring lobby deliveries inside before dinner",
      },
    ),
    defaultBonusPoints: 5,
    defaultDeductionPoints: 5,
    sortOrder: 0,
    nowMs: nowMs - 4 * MS_PER_DAY,
  }).toSnapshot();

  const coffeeReward = Reward.create({
    id: "reward-coffee",
    encryptedPayload: await cipher.encryptJson(
      rileyKey,
      rewardPayloadAad("reward-coffee", DEMO_RILEY_JAR_ID),
      {
        title: "Coffee run on me",
        description: "Any drink from the corner cafe",
      },
    ),
    cost: 20,
    stockRemaining: null,
    cooldownHours: null,
    sortOrder: 0,
    nowMs: nowMs - 4 * MS_PER_DAY,
  }).toSnapshot();

  rileyHh.setPinnedReward(coffeeReward.id, nowMs - MS_PER_DAY);
  const rileyHhSnap = rileyHh.toSnapshot();

  const rileyJar: DemoJarState = {
    jar: {
      ...createJarSnapshot({
        id: DEMO_RILEY_JAR_ID,
        ownerMemberId: DEMO_ALEX_ID,
        earnerMemberId: DEMO_RILEY_ID,
        assignerSlot: rileyHhSnap.assignerSlot,
        keyFingerprint: rileyFingerprint,
        encryptedProfile: rileyHhSnap.encryptedProfile,
        timezone: tz,
        nowMs: nowMs - 6 * MS_PER_DAY,
      }),
      balance: rileyHhSnap.balance,
      pinnedRewardId: rileyHhSnap.pinnedRewardId,
      version: rileyHhSnap.version,
      updatedAt: rileyHhSnap.updatedAt,
    },
    household: rileyHhSnap,
    members: [
      {
        jarId: DEMO_RILEY_JAR_ID,
        memberId: DEMO_ALEX_ID,
        role: "owner",
        createdAt: nowMs - 6 * MS_PER_DAY,
      },
      {
        jarId: DEMO_RILEY_JAR_ID,
        memberId: DEMO_SAM_ID,
        role: "organizer",
        createdAt: nowMs - 6 * MS_PER_DAY,
      },
      {
        jarId: DEMO_RILEY_JAR_ID,
        memberId: DEMO_RILEY_ID,
        role: "earner",
        createdAt: nowMs - 6 * MS_PER_DAY,
      },
    ],
    quests: [plantsQuest],
    rules: [packagesRule],
    rewards: [coffeeReward],
    redemptions: [],
    themes: [],
    activity: [{ ...internetNew, seq: 1, actorMemberId: DEMO_ALEX_ID, reactions: [] }],
    nextSeq: 2,
    idempotency: new Map(),
  };

  const keys = new Map<string, Uint8Array>([
    [jarKeyScopeFor(alexAuth, PRIMARY_JAR_ID), new Uint8Array(primaryKey)],
    [jarKeyScopeFor(samAuth, PRIMARY_JAR_ID), new Uint8Array(primaryKey)],
    [jarKeyScopeFor(alexAuth, DEMO_RILEY_JAR_ID), new Uint8Array(rileyKey)],
    [jarKeyScopeFor(samAuth, DEMO_RILEY_JAR_ID), new Uint8Array(rileyKey)],
  ]);

  return {
    members,
    jars: new Map([
      [PRIMARY_JAR_ID, primaryJar],
      [DEMO_RILEY_JAR_ID, rileyJar],
    ]),
    keys,
  };
}
