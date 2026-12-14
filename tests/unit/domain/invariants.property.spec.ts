import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { NewActivityEntry } from "../../../src/shared/domain/activity/activity-entry";
import {
  Household,
  type RoleSwapBalanceMode,
} from "../../../src/shared/domain/household/household";
import {
  otherMemberSlot,
  MEMBER_SLOTS,
  type MemberSlot,
} from "../../../src/shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { Quest } from "../../../src/shared/domain/quests/quest";
import { Redemption } from "../../../src/shared/domain/rewards/redemption";
import { Reward } from "../../../src/shared/domain/rewards/reward";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const DUMMY_ENVELOPE: CipherEnvelope = { v: 1, iv: "aXYxMjM0NTY3ODkw", ct: "Y3QxMjM0NTY3ODkw" };
const FINGERPRINT = "0123456789abcdef0123456789abcdef";

type DomainCommand =
  | {
      readonly type: "adjust";
      readonly actor: MemberSlot;
      readonly kind: "bonus" | "deduction";
      readonly amount: number;
    }
  | {
      readonly type: "swap";
      readonly actor: MemberSlot;
      readonly balanceMode: RoleSwapBalanceMode;
    }
  | {
      readonly type: "quest_complete";
      readonly actor: MemberSlot;
      readonly points: number;
      readonly requiresApproval: boolean;
    }
  | { readonly type: "quest_approve"; readonly actor: MemberSlot }
  | { readonly type: "quest_reject"; readonly actor: MemberSlot }
  | { readonly type: "reward_redeem"; readonly actor: MemberSlot; readonly cost: number }
  | { readonly type: "redemption_fulfill"; readonly actor: MemberSlot }
  | { readonly type: "redemption_refund"; readonly actor: MemberSlot };

const memberSlotArb = fc.constantFrom<MemberSlot>("member_a", "member_b");

const commandArb: fc.Arbitrary<DomainCommand> = fc.oneof(
  fc.record({
    type: fc.constant("adjust" as const),
    actor: memberSlotArb,
    kind: fc.constantFrom<"bonus" | "deduction">("bonus", "deduction"),
    amount: fc.integer({ min: 1, max: 500 }),
  }),
  fc.record({
    type: fc.constant("swap" as const),
    actor: memberSlotArb,
    balanceMode: fc.constantFrom<RoleSwapBalanceMode>("keep", "reset"),
  }),
  fc.record({
    type: fc.constant("quest_complete" as const),
    actor: memberSlotArb,
    points: fc.integer({ min: 1, max: 250 }),
    requiresApproval: fc.boolean(),
  }),
  fc.record({
    type: fc.constant("quest_approve" as const),
    actor: memberSlotArb,
  }),
  fc.record({
    type: fc.constant("quest_reject" as const),
    actor: memberSlotArb,
  }),
  fc.record({
    type: fc.constant("reward_redeem" as const),
    actor: memberSlotArb,
    cost: fc.integer({ min: 1, max: 300 }),
  }),
  fc.record({
    type: fc.constant("redemption_fulfill" as const),
    actor: memberSlotArb,
  }),
  fc.record({
    type: fc.constant("redemption_refund" as const),
    actor: memberSlotArb,
  }),
);

function assertInvariants(household: Household, ledger: readonly NewActivityEntry[]): void {
  const snap = household.toSnapshot();

  // 1. Exactly one member holds assigner and the other holds earner.
  const assigner = snap.assignerSlot;
  const earner = otherMemberSlot(assigner);
  expect(MEMBER_SLOTS).toContain(assigner);
  expect(MEMBER_SLOTS).toContain(earner);
  expect(assigner).not.toBe(earner);
  expect(household.roleFor(assigner)).toBe("assigner");
  expect(household.roleFor(earner)).toBe("earner");

  // 2. Sum of ALL deltas from genesis equals current balance.
  const totalDelta = ledger.reduce((sum, entry) => sum + entry.delta, 0);
  expect(totalDelta).toBe(snap.balance);

  // 3. Sum of deltas strictly after the latest balance_reset equals current balance.
  let latestResetIdx = -1;
  for (let i = ledger.length - 1; i >= 0; i -= 1) {
    if (ledger[i]?.entryType === "balance_reset") {
      latestResetIdx = i;
      break;
    }
  }
  const deltaSinceReset = ledger
    .slice(latestResetIdx + 1)
    .reduce((sum, entry) => sum + entry.delta, 0);
  expect(deltaSinceReset).toBe(snap.balance);

  // 4. Every ledger entry's balanceAfter matches running balance.
  let running = 0;
  for (const entry of ledger) {
    running += entry.delta;
    expect(entry.balanceAfter).toBe(running);
  }
}

describe("Domain property-based invariants (fast-check)", () => {
  it("preserves balance ledger sum, exclusive roles, earner authorization boundaries, and strict version monotonicity across random command sequences", () => {
    fc.assert(
      fc.property(
        memberSlotArb,
        fc.array(commandArb, { minLength: 1, maxLength: 60 }),
        (initialAssigner, commands) => {
          let nowMs = 1_700_000_000_000;
          let seq = 0;
          const nextId = (prefix: string): string => {
            seq += 1;
            return `${prefix}-${seq}`;
          };

          const household = Household.initialize({
            assignerSlot: initialAssigner,
            keyFingerprint: FINGERPRINT,
            encryptedProfile: DUMMY_ENVELOPE,
            timezone: "UTC",
            nowMs,
          });
          const ledger: NewActivityEntry[] = [];
          const pendingQuests: Quest[] = [];
          const pendingRedemptions: Redemption[] = [];

          assertInvariants(household, ledger);

          for (const cmd of commands) {
            nowMs += 1000;
            const before = household.toSnapshot();
            const isAssigner = cmd.actor === before.assignerSlot;

            switch (cmd.type) {
              case "adjust": {
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.adjustPoints({
                      actor: cmd.actor,
                      kind: cmd.kind,
                      amount: cmd.amount,
                      entryId: nextId("adj"),
                      encryptedMeta: null,
                      nowMs,
                    });
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                  expect(household.toSnapshot().balance).toBe(before.balance);
                } else {
                  const entry = household.adjustPoints({
                    actor: cmd.actor,
                    kind: cmd.kind,
                    amount: cmd.amount,
                    entryId: nextId("adj"),
                    encryptedMeta: null,
                    nowMs,
                  });
                  ledger.push(entry);
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "swap": {
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.swapRoles({
                      actor: cmd.actor,
                      balanceMode: cmd.balanceMode,
                      resetEntryId: nextId("rst"),
                      swapEntryId: nextId("swp"),
                      nowMs,
                    });
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                  expect(household.toSnapshot().assignerSlot).toBe(before.assignerSlot);
                } else {
                  const entries = household.swapRoles({
                    actor: cmd.actor,
                    balanceMode: cmd.balanceMode,
                    resetEntryId: nextId("rst"),
                    swapEntryId: nextId("swp"),
                    nowMs,
                  });
                  ledger.push(...entries);
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                  expect(household.toSnapshot().assignerSlot).toBe(
                    otherMemberSlot(before.assignerSlot),
                  );
                }
                break;
              }

              case "quest_complete": {
                const quest = Quest.create({
                  id: nextId("q"),
                  encryptedPayload: DUMMY_ENVELOPE,
                  points: cmd.points,
                  requiresApproval: cmd.requiresApproval,
                  recurrence: { type: "none" },
                  sortOrder: seq,
                  timezone: "UTC",
                  nowMs,
                });
                if (isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.assertEarner(cmd.actor);
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                } else {
                  household.assertEarner(cmd.actor);
                  if (cmd.requiresApproval) {
                    quest.submitForApproval({
                      submissionId: nextId("sub"),
                      pendingNoteEnc: null,
                      nowMs,
                    });
                    household.touchVersion(nowMs);
                    pendingQuests.push(quest);
                  } else {
                    quest.completeDirect(nowMs);
                    const entry = household.creditQuestPoints({
                      actor: cmd.actor,
                      entryType: "quest_completed",
                      points: quest.toSnapshot().points,
                      questId: quest.toSnapshot().id,
                      entryId: nextId("qe"),
                      encryptedMeta: null,
                      nowMs,
                    });
                    ledger.push(entry);
                  }
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "quest_approve": {
                const quest = pendingQuests[0];
                if (quest === undefined) {
                  break;
                }
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.assertAssigner(cmd.actor);
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                } else {
                  household.assertAssigner(cmd.actor);
                  quest.approve(nowMs);
                  const entry = household.creditQuestPoints({
                    actor: cmd.actor,
                    entryType: "quest_approved",
                    points: quest.toSnapshot().points,
                    questId: quest.toSnapshot().id,
                    entryId: nextId("qa"),
                    encryptedMeta: null,
                    nowMs,
                  });
                  ledger.push(entry);
                  pendingQuests.shift();
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "quest_reject": {
                const quest = pendingQuests[0];
                if (quest === undefined) {
                  break;
                }
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.assertAssigner(cmd.actor);
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                } else {
                  household.assertAssigner(cmd.actor);
                  quest.reject({ rejectionNoteEnc: null, nowMs });
                  household.touchVersion(nowMs);
                  pendingQuests.shift();
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "reward_redeem": {
                const reward = Reward.create({
                  id: nextId("rw"),
                  encryptedPayload: DUMMY_ENVELOPE,
                  cost: cmd.cost,
                  stockRemaining: 1,
                  cooldownHours: null,
                  sortOrder: seq,
                  nowMs,
                });
                if (isAssigner || before.balance < cmd.cost) {
                  let thrown: unknown = null;
                  try {
                    household.redeemRewardPoints({
                      actor: cmd.actor,
                      cost: cmd.cost,
                      redemptionId: nextId("rd"),
                      entryId: nextId("re"),
                      encryptedMeta: null,
                      nowMs,
                    });
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe(
                      isAssigner ? "UNAUTHORIZED_ROLE" : "INSUFFICIENT_POINTS",
                    );
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                  expect(household.toSnapshot().balance).toBe(before.balance);
                } else {
                  reward.recordRedemption(nowMs);
                  const redemptionId = nextId("rd");
                  const redemption = Redemption.createPending({
                    id: redemptionId,
                    rewardId: reward.toSnapshot().id,
                    encryptedSnapshot: DUMMY_ENVELOPE,
                    cost: cmd.cost,
                    redeemedBy: cmd.actor,
                    nowMs,
                  });
                  const entry = household.redeemRewardPoints({
                    actor: cmd.actor,
                    cost: cmd.cost,
                    redemptionId,
                    entryId: nextId("re"),
                    encryptedMeta: null,
                    nowMs,
                  });
                  ledger.push(entry);
                  pendingRedemptions.push(redemption);
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "redemption_fulfill": {
                const redemption = pendingRedemptions[0];
                if (redemption === undefined) {
                  break;
                }
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.assertAssigner(cmd.actor);
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                } else {
                  household.assertAssigner(cmd.actor);
                  redemption.fulfill(null, nowMs);
                  household.touchVersion(nowMs);
                  pendingRedemptions.shift();
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }

              case "redemption_refund": {
                const redemption = pendingRedemptions[0];
                if (redemption === undefined) {
                  break;
                }
                if (!isAssigner) {
                  let thrown: unknown = null;
                  try {
                    household.refundRewardPoints({
                      actor: cmd.actor,
                      cost: redemption.toSnapshot().cost,
                      redemptionId: redemption.toSnapshot().id,
                      entryId: nextId("rf"),
                      encryptedMeta: null,
                      nowMs,
                    });
                  } catch (error) {
                    thrown = error;
                  }
                  expect(thrown).toBeInstanceOf(DomainError);
                  if (thrown instanceof DomainError) {
                    expect(thrown.code).toBe("UNAUTHORIZED_ROLE");
                  }
                  expect(household.toSnapshot().version).toBe(before.version);
                } else {
                  redemption.refund(null, nowMs);
                  const entry = household.refundRewardPoints({
                    actor: cmd.actor,
                    cost: redemption.toSnapshot().cost,
                    redemptionId: redemption.toSnapshot().id,
                    entryId: nextId("rf"),
                    encryptedMeta: null,
                    nowMs,
                  });
                  ledger.push(entry);
                  pendingRedemptions.shift();
                  expect(household.toSnapshot().version).toBe(before.version + 1);
                }
                break;
              }
            }

            assertInvariants(household, ledger);
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});
