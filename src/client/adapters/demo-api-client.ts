import * as v from "valibot";
import {
  adjustPointsResponseSchema,
  customThemeMutationDtoSchema,
  deleteCustomThemeDtoSchema,
  questActionResponseSchema,
  redemptionActionResponseSchema,
  swapRolesResponseSchema,
} from "../../shared/contracts/wire-schemas";
import type { ActivityEntry, NewActivityEntry } from "../../shared/domain/activity/activity-entry";
import { Household, type HouseholdSnapshot } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import {
  actorSlotForJarRole,
  assertCanSwapJarRoles,
  assertJarActive,
  assertJarEarner,
  assertJarOrganizer,
  assertJarOwner,
  assertMemberCanInvite,
  assertMemberIsAdmin,
  createJarSnapshot,
  normalizeMemberEmail,
  PRIMARY_JAR_ID,
  type InstanceMember,
  type JarMember,
  type JarRole,
  type JarSummary,
} from "../../shared/domain/jars/jar";
import { Quest } from "../../shared/domain/quests/quest";
import { Redemption } from "../../shared/domain/rewards/redemption";
import { Reward } from "../../shared/domain/rewards/reward";
import { HouseRule } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import {
  createCustomThemeRecord,
  MAX_HOUSEHOLD_CUSTOM_THEMES,
  updateCustomThemeRecord,
  validateCustomThemeId,
} from "../../shared/domain/themes/custom-theme";
import {
  ApiHttpError,
  type BrowserPushPort,
  type CipherPort,
  type ClientApiPort,
  type KeyStorePort,
  type LiveSyncPort,
  type OfflineCachePort,
  type OfflineQueuePort,
  type OfflineWorkspaceSnapshot,
  type QueuedOfflineMutation,
} from "../application/ports";
import { createInitialDemoState, demoAuthMemberForSlot, type DemoJarState } from "./demo-seed";

export interface DemoRuntime {
  readonly api: ClientApiPort;
  readonly keyStore: KeyStorePort;
  readonly offlineCache: OfflineCachePort;
  readonly offlineQueue: OfflineQueuePort;
  readonly liveSync: LiveSyncPort;
  readonly browserPush: BrowserPushPort;
  reset(): Promise<void>;
}

function statusForDomainError(code: DomainError["code"]): number {
  switch (code) {
    case "UNAUTHORIZED_ROLE":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "INVALID_INPUT":
      return 400;
    case "INVALID_STATE_TRANSITION":
    case "INSUFFICIENT_POINTS":
    case "OUT_OF_STOCK":
    case "COOLDOWN_ACTIVE":
      return 409;
  }
}

function runDomain<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof DomainError) {
      throw new ApiHttpError(error.message, statusForDomainError(error.code), error.code);
    }
    throw error;
  }
}

export async function createDemoRuntime(deps: {
  readonly cipher: CipherPort;
  readonly now?: () => number;
  readonly createId?: () => string;
}): Promise<DemoRuntime> {
  const now = deps.now ?? (() => Date.now());
  const createId = deps.createId ?? (() => crypto.randomUUID());

  let seed = await createInitialDemoState({ cipher: deps.cipher, nowMs: now() });
  let devMember: MemberSlot = "member_a";
  let lastMember: ReturnType<typeof demoAuthMemberForSlot> | null = null;
  let activeJarId: string | null = null;
  const offlineSnapshots = new Map<string, OfflineWorkspaceSnapshot>();
  const offlineQueues = new Map<string, readonly QueuedOfflineMutation[]>();

  function activeAuthMember(): ReturnType<typeof demoAuthMemberForSlot> {
    return demoAuthMemberForSlot(devMember);
  }

  function activeInstanceMember(): InstanceMember {
    const auth = activeAuthMember();
    const id = auth.memberId ?? "member-alex";
    const found = seed.members.get(id);
    if (found === undefined) {
      throw new ApiHttpError("Access denied.", 404, "NOT_FOUND");
    }
    if (found.revokedAt !== null) {
      throw new ApiHttpError("Access denied.", 404, "NOT_FOUND");
    }
    return found;
  }

  function requireJarAccess(
    jarIdRaw: string | undefined,
    options: { readonly requireActive?: boolean } = {},
  ): {
    readonly state: DemoJarState;
    readonly role: JarRole;
    readonly actorSlot: MemberSlot;
    readonly member: InstanceMember;
  } {
    const member = activeInstanceMember();
    const jarId = jarIdRaw ?? PRIMARY_JAR_ID;
    const state = seed.jars.get(jarId);
    if (state === undefined) {
      throw new ApiHttpError("Not Found", 404, "NOT_FOUND");
    }
    const jarMembership = state.members.find((item) => item.memberId === member.id);
    if (jarMembership === undefined) {
      throw new ApiHttpError("Not Found", 404, "NOT_FOUND");
    }
    if (options.requireActive === true) {
      runDomain(() => {
        assertJarActive(state.jar);
      });
    }
    const actorSlot = actorSlotForJarRole(state.jar, jarMembership.role);
    return { state, role: jarMembership.role, actorSlot, member };
  }

  function syncJarFromHousehold(state: DemoJarState, household: Household): HouseholdSnapshot {
    const snap = household.toSnapshot();
    state.household = snap;
    state.jar = {
      ...state.jar,
      assignerSlot: snap.assignerSlot,
      balance: snap.balance,
      encryptedProfile: snap.encryptedProfile,
      timezone: snap.timezone,
      pausedAt: snap.pausedAt,
      pinnedRewardId: snap.pinnedRewardId,
      version: snap.version,
      updatedAt: snap.updatedAt,
    };
    return snap;
  }

  function appendActivity(
    state: DemoJarState,
    entry: NewActivityEntry,
    actorMemberId: string,
  ): ActivityEntry {
    const saved: ActivityEntry = {
      ...entry,
      seq: state.nextSeq,
      actorMemberId,
      reactions: [],
    };
    state.nextSeq += 1;
    state.activity.unshift(saved);
    return saved;
  }

  function countPendingApprovals(state: DemoJarState): number {
    let total = 0;
    for (const quest of state.quests) {
      if (quest.status === "pending_approval") {
        total += 1;
      }
    }
    for (const redemption of state.redemptions) {
      if (redemption.status === "pending") {
        total += 1;
      }
    }
    return total;
  }

  function runIdempotent<T>(
    state: DemoJarState,
    actorSlot: MemberSlot,
    key: string,
    schema: v.GenericSchema<T>,
    work: () => T,
  ): T {
    const cacheKey = `${actorSlot}:${key}`;
    const cached = state.idempotency.get(cacheKey);
    if (cached !== undefined) {
      return v.parse(schema, JSON.parse(cached));
    }
    const result = runDomain(work);
    state.idempotency.set(cacheKey, JSON.stringify(result));
    return result;
  }

  function upsertMemberByEmail(rawEmail: string, invitedBy: string): InstanceMember {
    const normalized = runDomain(() => normalizeMemberEmail(rawEmail));
    for (const item of seed.members.values()) {
      if (item.email === normalized) {
        if (item.revokedAt !== null) {
          const restored: InstanceMember = { ...item, revokedAt: null };
          seed.members.set(restored.id, restored);
          return restored;
        }
        return item;
      }
    }
    const created: InstanceMember = {
      id: createId(),
      email: normalized,
      isAdmin: false,
      canCreateJars: false,
      invitedBy,
      createdAt: now(),
      revokedAt: null,
    };
    seed.members.set(created.id, created);
    return created;
  }

  const keyStore: KeyStorePort = {
    loadKey(scope: string): Promise<Uint8Array | null> {
      const key = seed.keys.get(scope);
      return Promise.resolve(key === undefined ? null : new Uint8Array(key));
    },
    saveKey(scope: string, rawKey: Uint8Array): Promise<void> {
      seed.keys.set(scope, new Uint8Array(rawKey));
      return Promise.resolve();
    },
    clearKey(scope: string): Promise<void> {
      seed.keys.delete(scope);
      return Promise.resolve();
    },
  };

  const offlineCache: OfflineCachePort = {
    saveLastMember(member): void {
      lastMember = member;
    },
    loadLastMember() {
      return lastMember;
    },
    saveActiveJarId(jarId: string): void {
      const trimmed = jarId.trim();
      if (trimmed.length > 0) {
        activeJarId = trimmed;
      }
    },
    loadActiveJarId(): string | null {
      return activeJarId;
    },
    save(scope: string, _rawKey: Uint8Array, snapshot: OfflineWorkspaceSnapshot): Promise<void> {
      offlineSnapshots.set(scope, snapshot);
      return Promise.resolve();
    },
    load(scope: string): Promise<OfflineWorkspaceSnapshot | null> {
      return Promise.resolve(offlineSnapshots.get(scope) ?? null);
    },
    clear(scope: string): Promise<void> {
      offlineSnapshots.delete(scope);
      return Promise.resolve();
    },
  };

  const offlineQueue: OfflineQueuePort = {
    load(scope: string): Promise<readonly QueuedOfflineMutation[]> {
      return Promise.resolve(offlineQueues.get(scope) ?? []);
    },
    save(
      scope: string,
      _rawKey: Uint8Array,
      items: readonly QueuedOfflineMutation[],
    ): Promise<void> {
      if (items.length === 0) {
        offlineQueues.delete(scope);
      } else {
        offlineQueues.set(scope, [...items]);
      }
      return Promise.resolve();
    },
    clear(scope: string): Promise<void> {
      offlineQueues.delete(scope);
      return Promise.resolve();
    },
  };

  const liveSync: LiveSyncPort = {
    connect(callbacks) {
      callbacks.onStatusChange(true);
      return () => undefined;
    },
  };

  const browserPush: BrowserPushPort = {
    isSupported: () => false,
    getPermission: () => "unsupported",
    registerServiceWorker: () => Promise.resolve(),
    subscribeToUpdates: () => () => undefined,
    applyUpdate: () => Promise.resolve(),
    getCurrentSubscription: () => Promise.resolve(null),
    subscribe: () => Promise.reject(new Error("Notifications are unavailable in demo mode.")),
    unsubscribe: () => Promise.resolve(null),
  };

  const api: ClientApiPort = {
    getDevMemberOverride(): MemberSlot {
      return devMember;
    },

    setDevMemberOverride(slot: MemberSlot): void {
      devMember = slot;
    },

    getCurrentMember() {
      return Promise.resolve(activeAuthMember());
    },

    listMembers() {
      const actor = activeInstanceMember();
      runDomain(() => {
        assertMemberCanInvite(actor);
      });
      return Promise.resolve({ members: Array.from(seed.members.values()) });
    },

    inviteMember(request) {
      const actor = activeInstanceMember();
      runDomain(() => {
        assertMemberCanInvite(actor);
      });
      const member = upsertMemberByEmail(request.email, actor.id);
      if (request.canCreateJars === true && actor.isAdmin && !member.canCreateJars) {
        const updated: InstanceMember = { ...member, canCreateJars: true };
        seed.members.set(updated.id, updated);
        return Promise.resolve({ member: updated });
      }
      return Promise.resolve({ member });
    },

    updateMemberPermissions(memberId, request) {
      const actor = activeInstanceMember();
      runDomain(() => {
        assertMemberIsAdmin(actor);
      });
      const existing = seed.members.get(memberId);
      if (existing === undefined) {
        return Promise.reject(new ApiHttpError("Member not found.", 404, "NOT_FOUND"));
      }
      const updated: InstanceMember = { ...existing, canCreateJars: request.canCreateJars };
      seed.members.set(updated.id, updated);
      return Promise.resolve({ member: updated });
    },

    revokeMember(memberId) {
      const actor = activeInstanceMember();
      runDomain(() => {
        assertMemberIsAdmin(actor);
      });
      const existing = seed.members.get(memberId);
      if (existing === undefined) {
        return Promise.reject(new ApiHttpError("Member not found.", 404, "NOT_FOUND"));
      }
      if (existing.id === actor.id) {
        return Promise.reject(
          new ApiHttpError("You cannot revoke your own access.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const updated: InstanceMember = { ...existing, revokedAt: now() };
      seed.members.set(updated.id, updated);
      return Promise.resolve({ member: updated });
    },

    listJars() {
      const member = activeInstanceMember();
      const jars: JarSummary[] = [];
      for (const state of seed.jars.values()) {
        const entry = state.members.find((item) => item.memberId === member.id);
        if (entry === undefined) {
          continue;
        }
        jars.push({
          jar: state.jar,
          role: entry.role,
          members: [...state.members],
          pendingApprovalsCount: countPendingApprovals(state),
        });
      }
      return Promise.resolve({ jars });
    },

    createJar(request) {
      const actor = activeInstanceMember();
      runDomain(() => {
        assertMemberCanInvite(actor);
      });
      const nowMs = now();
      const jarId = request.id ?? createId();
      if (seed.jars.has(jarId)) {
        return Promise.reject(
          new ApiHttpError("A Jar with this ID already exists.", 409, "INVALID_STATE_TRANSITION"),
        );
      }

      let earner: InstanceMember | undefined;
      if (request.earnerMemberId !== undefined) {
        earner = seed.members.get(request.earnerMemberId);
      } else if (request.earnerEmail !== undefined) {
        earner = upsertMemberByEmail(request.earnerEmail, actor.id);
      }
      if (earner === undefined) {
        return Promise.reject(new ApiHttpError("Select a valid Jar Earner.", 400, "INVALID_INPUT"));
      }
      if (earner.revokedAt !== null) {
        return Promise.reject(new ApiHttpError("Select a valid Jar Earner.", 400, "INVALID_INPUT"));
      }
      if (earner.id === actor.id) {
        return Promise.reject(
          new ApiHttpError("Jar owner and earner must be different members.", 400, "INVALID_INPUT"),
        );
      }

      const jar = runDomain(() =>
        createJarSnapshot({
          id: jarId,
          ownerMemberId: actor.id,
          earnerMemberId: earner.id,
          assignerSlot: "member_a",
          keyFingerprint: request.keyFingerprint,
          encryptedProfile: request.encryptedProfile,
          timezone: request.timezone,
          nowMs,
        }),
      );

      const jarMembers: JarMember[] = [
        { jarId, memberId: actor.id, role: "owner", createdAt: nowMs },
        { jarId, memberId: earner.id, role: "earner", createdAt: nowMs },
      ];
      for (const coId of request.coOrganizerIds ?? []) {
        if (coId !== actor.id && coId !== earner.id && seed.members.has(coId)) {
          jarMembers.push({ jarId, memberId: coId, role: "organizer", createdAt: nowMs });
        }
      }

      const hhSnap: HouseholdSnapshot = {
        assignerSlot: "member_a",
        balance: 0,
        keyFingerprint: request.keyFingerprint,
        encryptedProfile: request.encryptedProfile,
        timezone: request.timezone,
        pausedAt: null,
        pinnedRewardId: null,
        version: 1,
        updatedAt: nowMs,
      };
      const jarState: DemoJarState = {
        jar,
        household: hhSnap,
        members: jarMembers,
        quests: [],
        rules: [],
        rewards: [],
        redemptions: [],
        themes: [],
        activity: [],
        nextSeq: 1,
        idempotency: new Map(),
      };
      seed.jars.set(jarId, jarState);

      return Promise.resolve({
        jar,
        role: "owner",
        members: [...jarMembers],
        pendingApprovalsCount: 0,
      });
    },

    archiveJar(jarId, archived) {
      const { state, role } = requireJarAccess(jarId);
      runDomain(() => {
        assertJarOwner(role);
      });
      if (jarId === PRIMARY_JAR_ID && archived) {
        return Promise.reject(
          new ApiHttpError("The primary Jar cannot be archived.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nextStatus = archived ? "archived" : "active";
      if (state.jar.status !== nextStatus) {
        const updatedAt = now();
        const version = state.jar.version + 1;
        state.jar = { ...state.jar, status: nextStatus, version, updatedAt };
        state.household = { ...state.household, version, updatedAt };
      }
      return Promise.resolve({ jar: state.jar });
    },

    deleteJar(jarId) {
      const { role } = requireJarAccess(jarId);
      runDomain(() => {
        assertJarOwner(role);
      });
      if (jarId === PRIMARY_JAR_ID) {
        return Promise.reject(
          new ApiHttpError("The primary Jar cannot be deleted.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      seed.jars.delete(jarId);
      return Promise.resolve({ deleted: true, jarId });
    },

    addJarMember(jarId, request) {
      const { state, role, member: actor } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOwner(role);
      });
      let target: InstanceMember | undefined;
      if (request.memberId !== undefined) {
        target = seed.members.get(request.memberId);
      } else if (request.email !== undefined) {
        target = upsertMemberByEmail(request.email, actor.id);
      }
      if (target === undefined) {
        return Promise.reject(new ApiHttpError("Member not found.", 404, "NOT_FOUND"));
      }
      if (target.revokedAt !== null) {
        return Promise.reject(new ApiHttpError("Member not found.", 404, "NOT_FOUND"));
      }
      if (state.members.some((item) => item.memberId === target.id)) {
        return Promise.reject(
          new ApiHttpError("Member is already in this Jar.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const added: JarMember = { jarId, memberId: target.id, role: "organizer", createdAt: nowMs };
      state.members.push(added);
      const version = state.jar.version + 1;
      state.jar = { ...state.jar, version, updatedAt: nowMs };
      state.household = { ...state.household, version, updatedAt: nowMs };
      return Promise.resolve({ member: added, members: [...state.members], version });
    },

    removeJarMember(jarId, memberId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOwner(role);
      });
      const existing = state.members.find((item) => item.memberId === memberId);
      if (existing?.role !== "organizer") {
        return Promise.reject(
          new ApiHttpError("Co-Organizer not found in this Jar.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      state.members = state.members.filter((item) => item.memberId !== memberId);
      const version = state.jar.version + 1;
      state.jar = { ...state.jar, version, updatedAt: nowMs };
      state.household = { ...state.household, version, updatedAt: nowMs };
      return Promise.resolve({ removed: true, members: [...state.members], version });
    },

    syncJarWorkspace(jarId, options = {}) {
      const { state, role } = requireJarAccess(jarId);
      const includeArchived = options.includeArchivedQuests === true;
      const includeInactive = options.includeInactiveRewards === true;
      const limit = options.activityLimit ?? 30;
      const nowMs = now();
      const hh = Household.rehydrate(state.household);
      const paused = hh.toSnapshot().pausedAt !== null;

      state.quests = state.quests.map((snapshot) => {
        const quest = Quest.rehydrate(snapshot);
        quest.syncCycle(nowMs, state.household.timezone, paused);
        return quest.toSnapshot();
      });

      const quests = includeArchived
        ? [...state.quests]
        : state.quests.filter((q) => q.status !== "archived");
      const rewards = includeInactive ? [...state.rewards] : state.rewards.filter((r) => r.active);
      const entries = state.activity.slice(0, limit);

      return Promise.resolve({
        initialized: true,
        jar: state.jar,
        role,
        members: [...state.members],
        household: state.household,
        quests,
        rules: [...state.rules],
        rewards,
        redemptions: [...state.redemptions],
        themes: [...state.themes],
        activity: {
          entries,
          hasMore: state.activity.length > limit,
        },
      });
    },

    initializeHousehold(request) {
      const state = seed.jars.get(PRIMARY_JAR_ID);
      if (state !== undefined) {
        return Promise.resolve({ initialized: true, household: state.household });
      }
      const nowMs = now();
      const hh = runDomain(() =>
        Household.initialize({
          assignerSlot: request.assignerSlot,
          keyFingerprint: request.keyFingerprint,
          encryptedProfile: request.encryptedProfile,
          timezone: request.timezone,
          nowMs,
        }),
      );
      return Promise.resolve({ initialized: true, household: hh.toSnapshot() });
    },

    updateHouseholdProfile(request, jarId) {
      const { state, role, actorSlot } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const hh = Household.rehydrate(state.household);
      runDomain(() => {
        hh.updateProfile(actorSlot, request.encryptedProfile, request.timezone, now());
      });
      return Promise.resolve({
        initialized: true,
        household: syncJarFromHousehold(state, hh),
      });
    },

    setPauseMode(paused, jarId) {
      const { state, role, actorSlot } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const nowMs = now();
      const hh = Household.rehydrate(state.household);
      const previouslyPausedAt = state.household.pausedAt;
      if (!paused && previouslyPausedAt !== null) {
        state.quests = state.quests.map((snapshot) => {
          const quest = Quest.rehydrate(snapshot);
          quest.resumeFromPause(previouslyPausedAt, nowMs, state.household.timezone);
          return quest.toSnapshot();
        });
      }
      runDomain(() => {
        hh.setPaused(actorSlot, paused, nowMs);
      });
      return Promise.resolve({
        initialized: true,
        household: syncJarFromHousehold(state, hh),
      });
    },

    setPinnedReward(rewardId, jarId) {
      const { state } = requireJarAccess(jarId, { requireActive: true });
      if (rewardId !== null) {
        const reward = state.rewards.find((item) => item.id === rewardId && item.active);
        if (reward === undefined) {
          return Promise.reject(
            new ApiHttpError(
              "Select an active reward to pin as goal.",
              409,
              "INVALID_STATE_TRANSITION",
            ),
          );
        }
      }
      const hh = Household.rehydrate(state.household);
      runDomain(() => {
        hh.setPinnedReward(rewardId, now());
      });
      return Promise.resolve({
        initialized: true,
        household: syncJarFromHousehold(state, hh),
      });
    },

    swapRoles(request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, request.idempotencyKey, swapRolesResponseSchema, () => {
          assertJarOrganizer(role);
          assertCanSwapJarRoles(state.members);
          const nowMs = now();
          const hh = Household.rehydrate(state.household);
          const newEntries = hh.swapRoles({
            actor: actorSlot,
            balanceMode: request.balanceMode,
            resetEntryId: request.resetEntryId,
            swapEntryId: request.swapEntryId,
            nowMs,
          });
          const savedEntries = newEntries.map((entry) => appendActivity(state, entry, member.id));
          const hhSnap = syncJarFromHousehold(state, hh);
          state.jar = {
            ...state.jar,
            ownerMemberId: state.jar.earnerMemberId,
            earnerMemberId: state.jar.ownerMemberId,
          };
          state.members = state.members.map((item) => ({
            ...item,
            role: item.role === "owner" ? "earner" : "owner",
          }));
          return { household: hhSnap, entries: savedEntries };
        }),
      );
    },

    adjustPoints(request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, request.idempotencyKey, adjustPointsResponseSchema, () => {
          assertJarOrganizer(role);
          const hh = Household.rehydrate(state.household);
          const newEntry = hh.adjustPoints({
            actor: actorSlot,
            kind: request.kind,
            amount: request.amount,
            entryId: request.entryId,
            encryptedMeta: request.encryptedMeta,
            nowMs: now(),
          });
          const entry = appendActivity(state, newEntry, member.id);
          return { household: syncJarFromHousehold(state, hh), entry };
        }),
      );
    },

    reversePointAdjustment(targetEntryId, request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, request.idempotencyKey, adjustPointsResponseSchema, () => {
          assertJarOrganizer(role);
          const target = state.activity.find((item) => item.id === targetEntryId);
          if (
            target === undefined ||
            (target.entryType !== "bonus_awarded" && target.entryType !== "points_deducted")
          ) {
            throw new DomainError(
              "INVALID_STATE_TRANSITION",
              "Only bonus or deduction entries can be reversed.",
            );
          }
          if (target.refId !== null) {
            throw new DomainError(
              "INVALID_STATE_TRANSITION",
              "A reversal entry cannot be reversed again.",
            );
          }
          if (state.activity.some((item) => item.refId === target.id)) {
            throw new DomainError(
              "INVALID_STATE_TRANSITION",
              "This adjustment has already been reversed.",
            );
          }
          const hh = Household.rehydrate(state.household);
          const newEntry = hh.adjustPoints({
            actor: actorSlot,
            kind: target.entryType === "bonus_awarded" ? "deduction" : "bonus",
            amount: Math.abs(target.delta),
            entryId: request.entryId,
            refId: target.id,
            encryptedMeta: request.encryptedMeta,
            nowMs: now(),
          });
          const entry = appendActivity(state, newEntry, member.id);
          return { household: syncJarFromHousehold(state, hh), entry };
        }),
      );
    },

    setActivityReaction(entryId, reaction, jarId) {
      const { state, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      const idx = state.activity.findIndex((item) => item.id === entryId);
      const existing = idx >= 0 ? state.activity[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Activity entry not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const remaining = existing.reactions.filter(
        (item) => (item.memberId ?? item.memberSlot) !== member.id && item.memberSlot !== actorSlot,
      );
      const updatedReactions =
        reaction === null
          ? remaining
          : [
              ...remaining,
              {
                memberSlot: actorSlot,
                ...(member.id !== actorSlot ? { memberId: member.id } : {}),
                reaction,
                updatedAt: nowMs,
              },
            ];
      const updatedEntry: ActivityEntry = { ...existing, reactions: updatedReactions };
      state.activity[idx] = updatedEntry;
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ entry: updatedEntry, version: hhSnap.version });
    },

    listActivity(limit = 30, beforeSeq, jarId) {
      const { state } = requireJarAccess(jarId);
      const filtered =
        beforeSeq === undefined
          ? state.activity
          : state.activity.filter((item) => item.seq < beforeSeq);
      const entries = filtered.slice(0, limit);
      return Promise.resolve({
        entries,
        hasMore: filtered.length > limit,
      });
    },

    listQuests(includeArchived = false, jarId) {
      const { state } = requireJarAccess(jarId);
      const quests = includeArchived
        ? [...state.quests]
        : state.quests.filter((item) => item.status !== "archived");
      return Promise.resolve({ quests });
    },

    createQuest(request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const nowMs = now();
      const maxSort = state.quests.reduce((acc, q) => Math.max(acc, q.sortOrder + 1), 0);
      const quest = runDomain(() =>
        Quest.create({
          id: request.id,
          encryptedPayload: request.encryptedPayload,
          points: request.points,
          requiresApproval: request.requiresApproval,
          recurrence: request.recurrence,
          timezone: state.household.timezone,
          sortOrder: maxSort,
          nowMs,
        }),
      );
      const questSnap = quest.toSnapshot();
      state.quests.push(questSnap);
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ quest: questSnap, version: hhSnap.version });
    },

    updateQuest(questId, request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const idx = state.quests.findIndex((item) => item.id === questId);
      const existing = idx >= 0 ? state.quests[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Quest not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const quest = Quest.rehydrate(existing);
      runDomain(() => {
        quest.update({
          encryptedPayload: request.encryptedPayload,
          points: request.points,
          requiresApproval: request.requiresApproval,
          recurrence: request.recurrence,
          timezone: state.household.timezone,
          nowMs,
        });
      });
      const questSnap = quest.toSnapshot();
      state.quests[idx] = questSnap;
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ quest: questSnap, version: hhSnap.version });
    },

    archiveQuest(questId, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const idx = state.quests.findIndex((item) => item.id === questId);
      const existing = idx >= 0 ? state.quests[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Quest not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const quest = Quest.rehydrate(existing);
      runDomain(() => {
        quest.archive(nowMs);
      });
      const questSnap = quest.toSnapshot();
      state.quests[idx] = questSnap;
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ quest: questSnap, version: hhSnap.version });
    },

    completeQuest(questId, request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, request.idempotencyKey, questActionResponseSchema, () => {
          assertJarEarner(role);
          const idx = state.quests.findIndex((item) => item.id === questId);
          const existing = idx >= 0 ? state.quests[idx] : undefined;
          if (existing === undefined) {
            throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
          }
          const nowMs = now();
          const hh = Household.rehydrate(state.household);
          const quest = Quest.rehydrate(existing);
          quest.syncCycle(nowMs, state.household.timezone, hh.toSnapshot().pausedAt !== null);

          if (quest.toSnapshot().requiresApproval) {
            quest.submitForApproval({
              submissionId: request.submissionId,
              pendingNoteEnc: request.encryptedNote,
              nowMs,
            });
            const questSnap = quest.toSnapshot();
            state.quests[idx] = questSnap;
            hh.touchVersion(nowMs);
            return {
              household: syncJarFromHousehold(state, hh),
              quest: questSnap,
              entry: null,
            };
          }

          quest.completeDirect(nowMs);
          const questSnap = quest.toSnapshot();
          state.quests[idx] = questSnap;
          const newEntry = hh.creditQuestPoints({
            actor: actorSlot,
            entryType: "quest_completed",
            points: questSnap.points,
            questId: questSnap.id,
            entryId: request.entryId,
            encryptedMeta: request.encryptedActivityMeta,
            nowMs,
          });
          const entry = appendActivity(state, newEntry, member.id);
          return {
            household: syncJarFromHousehold(state, hh),
            quest: questSnap,
            entry,
          };
        }),
      );
    },

    approveQuest(questId, request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, request.idempotencyKey, questActionResponseSchema, () => {
          assertJarOrganizer(role);
          const idx = state.quests.findIndex((item) => item.id === questId);
          const existing = idx >= 0 ? state.quests[idx] : undefined;
          if (existing === undefined) {
            throw new DomainError("INVALID_STATE_TRANSITION", "Quest not found.");
          }
          const nowMs = now();
          const quest = Quest.rehydrate(existing);
          quest.approve(nowMs, request.encryptedApprovalNote ?? null);
          const questSnap = quest.toSnapshot();
          state.quests[idx] = questSnap;
          const hh = Household.rehydrate(state.household);
          const newEntry = hh.creditQuestPoints({
            actor: actorSlot,
            entryType: "quest_approved",
            points: questSnap.points,
            questId: questSnap.id,
            entryId: request.entryId,
            encryptedMeta: request.encryptedActivityMeta,
            nowMs,
          });
          const entry = appendActivity(state, newEntry, member.id);
          return {
            household: syncJarFromHousehold(state, hh),
            quest: questSnap,
            entry,
          };
        }),
      );
    },

    rejectQuest(questId, request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const idx = state.quests.findIndex((item) => item.id === questId);
      const existing = idx >= 0 ? state.quests[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Quest not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const quest = Quest.rehydrate(existing);
      runDomain(() => {
        quest.reject({ rejectionNoteEnc: request.encryptedRejectionNote, nowMs });
      });
      const questSnap = quest.toSnapshot();
      state.quests[idx] = questSnap;
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      return Promise.resolve({
        household: syncJarFromHousehold(state, hh),
        quest: questSnap,
        entry: null,
      });
    },

    listHouseRules(jarId) {
      const { state } = requireJarAccess(jarId);
      return Promise.resolve({ rules: [...state.rules] });
    },

    createHouseRule(request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const nowMs = now();
      const maxSort = state.rules.reduce((acc, r) => Math.max(acc, r.sortOrder + 1), 0);
      const rule = runDomain(() =>
        HouseRule.create({
          id: request.id,
          encryptedPayload: request.encryptedPayload,
          defaultBonusPoints: request.defaultBonusPoints,
          defaultDeductionPoints: request.defaultDeductionPoints,
          sortOrder: maxSort,
          nowMs,
        }),
      );
      const ruleSnap = rule.toSnapshot();
      state.rules.push(ruleSnap);
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ rule: ruleSnap, version: hhSnap.version });
    },

    updateHouseRule(ruleId, request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const idx = state.rules.findIndex((item) => item.id === ruleId);
      const existing = idx >= 0 ? state.rules[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("House rule not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const rule = HouseRule.rehydrate(existing);
      runDomain(() => {
        rule.update({
          encryptedPayload: request.encryptedPayload,
          defaultBonusPoints: request.defaultBonusPoints,
          defaultDeductionPoints: request.defaultDeductionPoints,
          nowMs,
        });
      });
      const ruleSnap = rule.toSnapshot();
      state.rules[idx] = ruleSnap;
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ rule: ruleSnap, version: hhSnap.version });
    },

    deleteHouseRule(ruleId, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const beforeLen = state.rules.length;
      state.rules = state.rules.filter((item) => item.id !== ruleId);
      if (state.rules.length === beforeLen) {
        return Promise.reject(
          new ApiHttpError("House rule not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(now());
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ deleted: true, version: hhSnap.version });
    },

    listShop(includeInactive = false, jarId) {
      const { state } = requireJarAccess(jarId);
      const rewards = includeInactive ? [...state.rewards] : state.rewards.filter((r) => r.active);
      return Promise.resolve({ rewards, redemptions: [...state.redemptions] });
    },

    createReward(request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const nowMs = now();
      const maxSort = state.rewards.reduce((acc, r) => Math.max(acc, r.sortOrder + 1), 0);
      const reward = runDomain(() =>
        Reward.create({
          id: request.id,
          encryptedPayload: request.encryptedPayload,
          cost: request.cost,
          stockRemaining: request.stockRemaining,
          cooldownHours: request.cooldownHours,
          sortOrder: maxSort,
          nowMs,
        }),
      );
      const rewardSnap = reward.toSnapshot();
      state.rewards.push(rewardSnap);
      const hh = Household.rehydrate(state.household);
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ reward: rewardSnap, version: hhSnap.version });
    },

    updateReward(rewardId, request, jarId) {
      const { state, role } = requireJarAccess(jarId, { requireActive: true });
      runDomain(() => {
        assertJarOrganizer(role);
      });
      const idx = state.rewards.findIndex((item) => item.id === rewardId);
      const existing = idx >= 0 ? state.rewards[idx] : undefined;
      if (existing === undefined) {
        return Promise.reject(
          new ApiHttpError("Reward not found.", 409, "INVALID_STATE_TRANSITION"),
        );
      }
      const nowMs = now();
      const reward = Reward.rehydrate(existing);
      runDomain(() => {
        reward.update({
          encryptedPayload: request.encryptedPayload,
          cost: request.cost,
          stockRemaining: request.stockRemaining,
          cooldownHours: request.cooldownHours,
          active: request.active,
          nowMs,
        });
      });
      const rewardSnap = reward.toSnapshot();
      state.rewards[idx] = rewardSnap;
      const hh = Household.rehydrate(state.household);
      if (!rewardSnap.active) {
        hh.clearPinnedRewardIfMatches(rewardSnap.id);
      }
      hh.touchVersion(nowMs);
      const hhSnap = syncJarFromHousehold(state, hh);
      return Promise.resolve({ reward: rewardSnap, version: hhSnap.version });
    },

    redeemReward(rewardId, request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(
          state,
          actorSlot,
          request.idempotencyKey,
          redemptionActionResponseSchema,
          () => {
            assertJarEarner(role);
            const idx = state.rewards.findIndex((item) => item.id === rewardId);
            const existing = idx >= 0 ? state.rewards[idx] : undefined;
            if (existing === undefined) {
              throw new DomainError("INVALID_STATE_TRANSITION", "Reward not found.");
            }
            const nowMs = now();
            const reward = Reward.rehydrate(existing);
            reward.recordRedemption(nowMs);
            const rewardSnap = reward.toSnapshot();
            state.rewards[idx] = rewardSnap;

            const hh = Household.rehydrate(state.household);
            const newEntry = hh.redeemRewardPoints({
              actor: actorSlot,
              cost: rewardSnap.cost,
              redemptionId: request.redemptionId,
              entryId: request.entryId,
              encryptedMeta: request.encryptedActivityMeta,
              nowMs,
            });
            hh.clearPinnedRewardIfMatches(rewardSnap.id);

            const redemption = Redemption.createPending({
              id: request.redemptionId,
              rewardId: rewardSnap.id,
              encryptedSnapshot: request.encryptedSnapshot,
              cost: rewardSnap.cost,
              redeemedBy: actorSlot,
              redeemedByMemberId: member.id,
              nowMs,
            });
            const redemptionSnap = redemption.toSnapshot();
            state.redemptions.unshift(redemptionSnap);
            const entry = appendActivity(state, newEntry, member.id);

            return {
              household: syncJarFromHousehold(state, hh),
              reward: rewardSnap,
              redemption: redemptionSnap,
              entry,
            };
          },
        ),
      );
    },

    fulfillRedemption(redemptionId, request, jarId) {
      const { state, role, actorSlot } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(
          state,
          actorSlot,
          request.idempotencyKey,
          redemptionActionResponseSchema,
          () => {
            assertJarOrganizer(role);
            const idx = state.redemptions.findIndex((item) => item.id === redemptionId);
            const existing = idx >= 0 ? state.redemptions[idx] : undefined;
            if (existing === undefined) {
              throw new DomainError("INVALID_STATE_TRANSITION", "Redemption not found.");
            }
            const nowMs = now();
            const redemption = Redemption.rehydrate(existing);
            redemption.fulfill(request.encryptedResolvedNote, nowMs);
            const redemptionSnap = redemption.toSnapshot();
            state.redemptions[idx] = redemptionSnap;
            const hh = Household.rehydrate(state.household);
            hh.touchVersion(nowMs);
            const reward =
              state.rewards.find((item) => item.id === redemptionSnap.rewardId) ?? null;
            return {
              household: syncJarFromHousehold(state, hh),
              reward,
              redemption: redemptionSnap,
              entry: null,
            };
          },
        ),
      );
    },

    refundRedemption(redemptionId, request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(
          state,
          actorSlot,
          request.idempotencyKey,
          redemptionActionResponseSchema,
          () => {
            assertJarOrganizer(role);
            const idx = state.redemptions.findIndex((item) => item.id === redemptionId);
            const existing = idx >= 0 ? state.redemptions[idx] : undefined;
            if (existing === undefined) {
              throw new DomainError("INVALID_STATE_TRANSITION", "Redemption not found.");
            }
            const nowMs = now();
            const redemption = Redemption.rehydrate(existing);
            redemption.refund(request.encryptedResolvedNote, nowMs);
            const redemptionSnap = redemption.toSnapshot();
            state.redemptions[idx] = redemptionSnap;

            let rewardSnap =
              state.rewards.find((item) => item.id === redemptionSnap.rewardId) ?? null;
            if (rewardSnap !== null) {
              const reward = Reward.rehydrate(rewardSnap);
              reward.restoreStockOnRefund(nowMs, redemptionSnap.createdAt);
              rewardSnap = reward.toSnapshot();
              const rIdx = state.rewards.findIndex((item) => item.id === rewardSnap?.id);
              if (rIdx >= 0) {
                state.rewards[rIdx] = rewardSnap;
              }
            }

            const hh = Household.rehydrate(state.household);
            const newEntry = hh.refundRewardPoints({
              actor: actorSlot,
              cost: redemptionSnap.cost,
              redemptionId: redemptionSnap.id,
              entryId: request.entryId,
              encryptedMeta: request.encryptedActivityMeta,
              nowMs,
            });
            const entry = appendActivity(state, newEntry, member.id);
            return {
              household: syncJarFromHousehold(state, hh),
              reward: rewardSnap,
              redemption: redemptionSnap,
              entry,
            };
          },
        ),
      );
    },

    createCustomTheme(request, jarId) {
      const { state, role, actorSlot, member } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(
          state,
          actorSlot,
          request.idempotencyKey,
          customThemeMutationDtoSchema,
          () => {
            assertJarOrganizer(role);
            const id = validateCustomThemeId(request.id);
            if (state.themes.some((item) => item.id === id)) {
              throw new DomainError(
                "INVALID_STATE_TRANSITION",
                "A custom theme with this ID already exists.",
              );
            }
            if (state.themes.length >= MAX_HOUSEHOLD_CUSTOM_THEMES) {
              throw new DomainError(
                "INVALID_INPUT",
                `At most ${MAX_HOUSEHOLD_CUSTOM_THEMES} shared themes are supported per Jar.`,
              );
            }
            const nowMs = now();
            const theme = createCustomThemeRecord({
              id,
              encryptedPayload: request.encryptedPayload,
              createdBy: actorSlot,
              createdByMemberId: member.id,
              nowMs,
            });
            state.themes.push(theme);
            const hh = Household.rehydrate(state.household);
            hh.touchVersion(nowMs);
            const hhSnap = syncJarFromHousehold(state, hh);
            return { theme, version: hhSnap.version };
          },
        ),
      );
    },

    updateCustomTheme(themeId, request, jarId) {
      const { state, role, actorSlot } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(
          state,
          actorSlot,
          request.idempotencyKey,
          customThemeMutationDtoSchema,
          () => {
            assertJarOrganizer(role);
            const idx = state.themes.findIndex((item) => item.id === themeId);
            const existing = idx >= 0 ? state.themes[idx] : undefined;
            if (existing === undefined) {
              throw new DomainError("INVALID_STATE_TRANSITION", "Custom theme not found.");
            }
            const nowMs = now();
            const theme = updateCustomThemeRecord({
              existing,
              encryptedPayload: request.encryptedPayload,
              nowMs,
            });
            state.themes[idx] = theme;
            const hh = Household.rehydrate(state.household);
            hh.touchVersion(nowMs);
            const hhSnap = syncJarFromHousehold(state, hh);
            return { theme, version: hhSnap.version };
          },
        ),
      );
    },

    deleteCustomTheme(themeId, idempotencyKey, jarId) {
      const { state, role, actorSlot } = requireJarAccess(jarId, { requireActive: true });
      return Promise.resolve(
        runIdempotent(state, actorSlot, idempotencyKey, deleteCustomThemeDtoSchema, () => {
          assertJarOrganizer(role);
          const idx = state.themes.findIndex((item) => item.id === themeId);
          if (idx < 0) {
            throw new DomainError("INVALID_STATE_TRANSITION", "Custom theme not found.");
          }
          state.themes.splice(idx, 1);
          const hh = Household.rehydrate(state.household);
          hh.touchVersion(now());
          const hhSnap = syncJarFromHousehold(state, hh);
          return { deleted: true, version: hhSnap.version };
        }),
      );
    },

    getPushConfig() {
      return Promise.resolve({ vapidPublicKey: null, configured: false });
    },

    listPushSubscriptions() {
      return Promise.resolve([]);
    },

    savePushSubscription(request) {
      const member = activeInstanceMember();
      return Promise.resolve({
        id: createId(),
        memberSlot: devMember,
        memberId: member.id,
        endpoint: request.endpoint,
        p256dh: request.p256dh,
        auth: request.auth,
        enabledEvents: [...request.enabledEvents],
        mutedJarIds: [...(request.mutedJarIds ?? [])],
        quietStartMinutes: request.quietStartMinutes ?? null,
        quietEndMinutes: request.quietEndMinutes ?? null,
        timezone: request.timezone ?? null,
        createdAt: now(),
        lastSeenAt: now(),
      });
    },

    deletePushSubscription() {
      return Promise.resolve();
    },

    notifyPush() {
      return Promise.resolve({ sent: 0, pruned: 0, skipped: 0 });
    },
  };

  return {
    api,
    keyStore,
    offlineCache,
    offlineQueue,
    liveSync,
    browserPush,
    async reset(): Promise<void> {
      devMember = "member_a";
      lastMember = null;
      activeJarId = null;
      offlineSnapshots.clear();
      offlineQueues.clear();
      seed = await createInitialDemoState({ cipher: deps.cipher, nowMs: now() });
    },
  };
}
