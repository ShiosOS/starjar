import { DurableObject } from "cloudflare:workers";
import {
  adjustPoints,
  listActivity,
  reversePointAdjustment,
  setActivityReaction,
  type ActivityPageDto,
  type AdjustPointsCommand,
  type AdjustPointsResult,
  type ReversePointAdjustmentCommand,
  type SetActivityReactionCommand,
  type SetActivityReactionResult,
} from "../use-cases/activity";
import {
  getHouseholdState,
  getSyncState,
  initializeHousehold,
  setPauseMode,
  setPinnedReward,
  swapRoles,
  updateHouseholdProfile,
  type GetSyncStateOptions,
  type HouseholdStateDto,
  type InitializeHouseholdCommand,
  type SetPauseModeCommand,
  type SetPinnedRewardCommand,
  type SwapRolesCommand,
  type SwapRolesResult,
  type UpdateHouseholdProfileCommand,
} from "../use-cases/household";
import {
  addJarMember,
  createJar,
  deleteJar,
  getJarSyncState,
  listMemberJars,
  removeJarMember,
  setJarArchived,
  swapJarRoles,
  withJarAccess,
  type AddJarMemberCommand,
  type AddJarMemberDto,
  type ArchiveJarCommand,
  type CreateJarCommand,
  type DeleteJarCommand,
  type DeleteJarDto,
  type JarListDto,
  type JarMutationDto,
  type RemoveJarMemberCommand,
  type RemoveJarMemberDto,
  type SwapJarRolesCommand,
  type SwapJarRolesResult,
} from "../use-cases/jars";
import {
  bootstrapAndResolveMember,
  inviteInstanceMember,
  listInstanceMembers,
  revokeInstanceMember,
  updateInstanceMember,
  type AuthIdentity,
  type BootstrapMembersConfig,
  type InviteMemberCommand,
  type MemberListDto,
  type MemberMutationDto,
  type RevokeMemberCommand,
  type UpdateMemberCommand,
} from "../use-cases/members";
import type { JarSyncStateDto, SyncStateDto } from "../../shared/contracts/wire-schemas";
import {
  createMakeup,
  listMakeups,
  sendBackMakeup,
  signOffMakeup,
  submitMakeupDone,
  type CreateMakeupCommand,
  type MakeupActionResult,
  type MakeupListDto,
  type MakeupMutationDto,
  type SendBackMakeupCommand,
  type SignOffMakeupCommand,
  type SubmitMakeupDoneCommand,
} from "../use-cases/makeups";
import {
  dispatchJarEncryptedPush,
  listMyPushSubscriptions,
  registerPushSubscription,
  unregisterPushSubscription,
  type DispatchJarEncryptedPushCommand,
  type PushDispatchResult,
  type PushSubscriptionListDto,
  type RegisterPushSubscriptionCommand,
} from "../use-cases/notifications";
import {
  approveQuest,
  archiveQuest,
  completeQuest,
  createQuest,
  listQuests,
  rejectQuest,
  updateQuest,
  type ApproveQuestCommand,
  type ArchiveQuestCommand,
  type CompleteQuestCommand,
  type CreateQuestCommand,
  type QuestActionResult,
  type QuestListDto,
  type QuestMutationDto,
  type RejectQuestCommand,
  type UpdateQuestCommand,
} from "../use-cases/quests";
import {
  createReward,
  fulfillRedemption,
  listShop,
  redeemReward,
  refundRedemption,
  updateReward,
  type CreateRewardCommand,
  type FulfillRedemptionCommand,
  type RedeemRewardCommand,
  type RedemptionActionResult,
  type RefundRedemptionCommand,
  type RewardMutationDto,
  type ShopDto,
  type UpdateRewardCommand,
} from "../use-cases/rewards";
import {
  createHouseRule,
  deleteHouseRule,
  listHouseRules,
  updateHouseRule,
  type CreateHouseRuleCommand,
  type DeleteHouseRuleCommand,
  type DeleteHouseRuleDto,
  type HouseRuleListDto,
  type HouseRuleMutationDto,
  type UpdateHouseRuleCommand,
} from "../use-cases/rules";
import {
  createCustomTheme,
  deleteCustomTheme,
  listCustomThemes,
  updateCustomTheme,
  type CreateCustomThemeCommand,
  type CustomThemeListDto,
  type CustomThemeMutationResult,
  type DeleteCustomThemeCommand,
  type DeleteCustomThemeResult,
  type UpdateCustomThemeCommand,
} from "../use-cases/themes";
import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import {
  assertCanSwapJarRoles,
  assertJarActive,
  PRIMARY_JAR_ID,
  type JarSummary,
  type MemberId,
} from "../../shared/domain/jars/jar";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import { DomainError, type DomainErrorCode } from "../../shared/domain/shared/errors";
import { createHealthStatus, type HealthStatus } from "../../shared/domain/shared/health";
import { SqliteHouseholdUnitOfWork } from "./sqlite-household-repository";
import { createVapidPushDelivery, type VapidEnvConfig } from "./vapid-push-adapter";

export const AUTHENTICATED_MEMBER_HEADER = "X-Starjar-Member-Id";

export type DoResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: DomainErrorCode; readonly message: string };

type WithoutActor<T> = Omit<T, "actor">;

export class HouseholdDurableObject extends DurableObject<Env> {
  readonly #uow: SqliteHouseholdUnitOfWork;

  public constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#uow = new SqliteHouseholdUnitOfWork(ctx.storage);
  }

  public override fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Not Found", { status: 404 });
    }
    const rawMemberId = request.headers.get(AUTHENTICATED_MEMBER_HEADER)?.trim();
    const memberId = rawMemberId !== undefined && rawMemberId.length > 0 ? rawMemberId : "member_a";
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [`member:${memberId}`]);
    return new Response(null, { status: 101, webSocket: client });
  }

  public override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      try {
        ws.send("pong");
      } catch (_error) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, "pong_failed");
        }
      }
    }
  }

  public override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    if (ws.readyState === WebSocket.CLOSED) {
      return;
    }
    try {
      ws.close(code, reason);
    } catch (_error) {
      ws.close();
    }
  }

  public checkHealth(): HealthStatus {
    const row = this.ctx.storage.sql.exec<{ ok: number }>("SELECT 1 AS ok").one();
    return createHealthStatus(row.ok);
  }

  public resolveAuthenticatedMember(
    identity: AuthIdentity,
    config: BootstrapMembersConfig,
  ): AuthenticatedMember | null {
    return bootstrapAndResolveMember(this.#uow, identity, config, Date.now());
  }

  public listMembers(actorMemberId: MemberId): DoResult<MemberListDto> {
    return this.#runAction(() => listInstanceMembers(this.#uow, actorMemberId));
  }

  public inviteMember(command: InviteMemberCommand): DoResult<MemberMutationDto> {
    return this.#runAction(() => inviteInstanceMember(this.#uow, command, Date.now()));
  }

  public updateMember(command: UpdateMemberCommand): DoResult<MemberMutationDto> {
    return this.#runAction(() => updateInstanceMember(this.#uow, command));
  }

  public revokeMember(command: RevokeMemberCommand): DoResult<MemberMutationDto> {
    const result = this.#runAction(() => revokeInstanceMember(this.#uow, command, Date.now()));
    if (result.ok) {
      const revokedId = result.data.member.id;
      const affectedMemberIds = this.#uow.runMultiJar((repo) => {
        const ids = new Set<MemberId>();
        for (const summary of repo.listJarsForMember(revokedId)) {
          for (const member of summary.members) {
            if (member.memberId !== revokedId) {
              ids.add(member.memberId);
            }
          }
        }
        return Array.from(ids);
      });
      this.#broadcastMembershipUpdated(affectedMemberIds, revokedId);
    }
    return result;
  }

  public listJars(actorMemberId: MemberId): DoResult<JarListDto> {
    return this.#runAction(() => listMemberJars(this.#uow, actorMemberId));
  }

  public createJar(command: CreateJarCommand): DoResult<JarSummary> {
    const result = this.#runMutation(
      (nowMs) => createJar(this.#uow, command, nowMs),
      (data) => data.jar.version,
      command.jarId,
    );
    if (result.ok) {
      this.#broadcastMembershipUpdated(result.data.members.map((member) => member.memberId));
    }
    return result;
  }

  public setJarArchived(command: ArchiveJarCommand): DoResult<JarMutationDto> {
    const result = this.#runMutation(
      (nowMs) => setJarArchived(this.#uow, command, nowMs),
      (data) => data.jar.version,
      command.jarId,
    );
    if (result.ok) {
      this.#broadcastMembershipUpdated(this.#activeJarMemberIds(command.jarId));
    }
    return result;
  }

  public deleteJar(command: DeleteJarCommand): DoResult<DeleteJarDto> {
    const priorMembers = this.#uow.runMultiJar((repo) =>
      repo.listJarMembers(command.jarId).map((member) => member.memberId),
    );
    const result = this.#runAction(() => deleteJar(this.#uow, command));
    if (result.ok) {
      this.#broadcastMembershipUpdated(priorMembers);
    }
    return result;
  }

  public addJarMember(command: AddJarMemberCommand): DoResult<AddJarMemberDto> {
    const result = this.#runMutation(
      (nowMs) => addJarMember(this.#uow, command, nowMs),
      (data) => data.version,
      command.jarId,
    );
    if (result.ok) {
      this.#broadcastMembershipUpdated(result.data.members.map((member) => member.memberId));
    }
    return result;
  }

  public removeJarMember(command: RemoveJarMemberCommand): DoResult<RemoveJarMemberDto> {
    const result = this.#runMutation(
      (nowMs) => removeJarMember(this.#uow, command, nowMs),
      (data) => data.version,
      command.jarId,
    );
    if (result.ok) {
      this.#broadcastMembershipUpdated([
        ...result.data.members.map((member) => member.memberId),
        command.targetMemberId,
      ]);
    }
    return result;
  }

  public getJarSyncState(
    jarId: string,
    actorMemberId: MemberId,
    options?: GetSyncStateOptions,
  ): DoResult<JarSyncStateDto> {
    return this.#runAction(() =>
      getJarSyncState(this.#uow, jarId, actorMemberId, Date.now(), options),
    );
  }

  public updateJarProfile(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<UpdateHouseholdProfileCommand>,
  ): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            updateHouseholdProfile(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.initialized ? data.household.version : null),
      jarId,
    );
  }

  public setJarPauseMode(
    jarId: string,
    actorMemberId: MemberId,
    paused: boolean,
  ): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => setPauseMode(jarUow, { actor: actorSlot, paused }, nowMs),
        ),
      (data) => (data.initialized ? data.household.version : null),
      jarId,
    );
  }

  public setJarPinnedReward(
    jarId: string,
    actorMemberId: MemberId,
    rewardId: string | null,
  ): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true },
          ({ actorSlot, jarUow }) => setPinnedReward(jarUow, { actor: actorSlot, rewardId }, nowMs),
        ),
      (data) => (data.initialized ? data.household.version : null),
      jarId,
    );
  }

  public swapJarRoles(command: SwapJarRolesCommand): DoResult<SwapJarRolesResult> {
    return this.#runMutation(
      (nowMs) => swapJarRoles(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
      command.jarId,
    );
  }

  public adjustJarPoints(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<AdjustPointsCommand>,
  ): DoResult<AdjustPointsResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => adjustPoints(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public listJarActivity(
    jarId: string,
    actorMemberId: MemberId,
    limit?: number,
    beforeSeq?: number,
  ): DoResult<ActivityPageDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) =>
        listActivity(jarUow, limit, beforeSeq),
      ),
    );
  }

  public reverseJarPointAdjustment(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<ReversePointAdjustmentCommand>,
  ): DoResult<AdjustPointsResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            reversePointAdjustment(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public setJarActivityReaction(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<SetActivityReactionCommand>,
  ): DoResult<SetActivityReactionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true },
          ({ actorSlot, jarUow }) =>
            setActivityReaction(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public listJarQuests(
    jarId: string,
    actorMemberId: MemberId,
    includeArchived?: boolean,
  ): DoResult<QuestListDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) =>
        listQuests(jarUow, Date.now(), includeArchived),
      ),
    );
  }

  public createJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CreateQuestCommand>,
  ): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => createQuest(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public updateJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<UpdateQuestCommand>,
  ): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => updateQuest(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public archiveJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    questId: string,
  ): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => archiveQuest(jarUow, { actor: actorSlot, id: questId }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public completeJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CompleteQuestCommand>,
  ): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "earner" },
          ({ actorSlot, jarUow }) => completeQuest(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public approveJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<ApproveQuestCommand>,
  ): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => approveQuest(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public rejectJarQuest(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<RejectQuestCommand>,
  ): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => rejectQuest(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public listJarHouseRules(jarId: string, actorMemberId: MemberId): DoResult<HouseRuleListDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) => listHouseRules(jarUow)),
    );
  }

  public createJarHouseRule(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CreateHouseRuleCommand>,
  ): DoResult<HouseRuleMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            createHouseRule(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public updateJarHouseRule(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<UpdateHouseRuleCommand>,
  ): DoResult<HouseRuleMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            updateHouseRule(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public deleteJarHouseRule(
    jarId: string,
    actorMemberId: MemberId,
    ruleId: string,
  ): DoResult<DeleteHouseRuleDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            deleteHouseRule(jarUow, { actor: actorSlot, id: ruleId }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public listJarMakeups(
    jarId: string,
    actorMemberId: MemberId,
    includeCleared?: boolean,
  ): DoResult<MakeupListDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) =>
        listMakeups(jarUow, includeCleared),
      ),
    );
  }

  public createJarMakeup(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CreateMakeupCommand>,
  ): DoResult<MakeupMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => createMakeup(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public submitJarMakeupDone(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<SubmitMakeupDoneCommand>,
  ): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "earner" },
          ({ actorSlot, jarUow }) =>
            submitMakeupDone(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public signOffJarMakeup(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<SignOffMakeupCommand>,
  ): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => signOffMakeup(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public sendBackJarMakeup(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<SendBackMakeupCommand>,
  ): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            sendBackMakeup(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public listJarShop(
    jarId: string,
    actorMemberId: MemberId,
    includeInactive?: boolean,
  ): DoResult<ShopDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) =>
        listShop(jarUow, includeInactive),
      ),
    );
  }

  public createJarReward(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CreateRewardCommand>,
  ): DoResult<RewardMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => createReward(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public updateJarReward(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<UpdateRewardCommand>,
  ): DoResult<RewardMutationDto> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) => updateReward(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => data.version,
      jarId,
    );
  }

  public redeemJarReward(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<RedeemRewardCommand>,
  ): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "earner" },
          ({ actorSlot, jarUow }) =>
            redeemReward(jarUow, { actor: actorSlot, actorMemberId, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public fulfillJarRedemption(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<FulfillRedemptionCommand>,
  ): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            fulfillRedemption(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public refundJarRedemption(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<RefundRedemptionCommand>,
  ): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true, requireRole: "organizer" },
          ({ actorSlot, jarUow }) =>
            refundRedemption(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.household.version),
      jarId,
    );
  }

  public listJarCustomThemes(jarId: string, actorMemberId: MemberId): DoResult<CustomThemeListDto> {
    return this.#runAction(() =>
      withJarAccess(this.#uow, jarId, actorMemberId, {}, ({ jarUow }) => listCustomThemes(jarUow)),
    );
  }

  public createJarCustomTheme(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<CreateCustomThemeCommand>,
  ): DoResult<CustomThemeMutationResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true },
          ({ actorSlot, jarUow }) =>
            createCustomTheme(jarUow, { actor: actorSlot, actorMemberId, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.version),
      jarId,
    );
  }

  public updateJarCustomTheme(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<UpdateCustomThemeCommand>,
  ): DoResult<CustomThemeMutationResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true },
          ({ actorSlot, jarUow }) =>
            updateCustomTheme(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.version),
      jarId,
    );
  }

  public deleteJarCustomTheme(
    jarId: string,
    actorMemberId: MemberId,
    command: WithoutActor<DeleteCustomThemeCommand>,
  ): DoResult<DeleteCustomThemeResult> {
    return this.#runMutation(
      (nowMs) =>
        withJarAccess(
          this.#uow,
          jarId,
          actorMemberId,
          { requireActive: true },
          ({ actorSlot, jarUow }) =>
            deleteCustomTheme(jarUow, { actor: actorSlot, ...command }, nowMs),
        ),
      (data) => (data.replayed ? null : data.version),
      jarId,
    );
  }

  public getHousehold(): DoResult<HouseholdStateDto> {
    return this.#runAction(() => getHouseholdState(this.#uow));
  }

  public getSyncState(options?: GetSyncStateOptions): DoResult<SyncStateDto> {
    return this.#runAction(() => getSyncState(this.#uow, Date.now(), options));
  }

  public initializeHousehold(command: InitializeHouseholdCommand): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) => initializeHousehold(this.#uow, command, nowMs),
      (data) => (data.initialized ? data.household.version : null),
    );
  }

  public updateHouseholdProfile(
    command: UpdateHouseholdProfileCommand,
  ): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) => updateHouseholdProfile(this.#uow, command, nowMs),
      (data) => (data.initialized ? data.household.version : null),
    );
  }

  public setPauseMode(command: SetPauseModeCommand): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) => setPauseMode(this.#uow, command, nowMs),
      (data) => (data.initialized ? data.household.version : null),
    );
  }

  public setPinnedReward(command: SetPinnedRewardCommand): DoResult<HouseholdStateDto> {
    return this.#runMutation(
      (nowMs) => setPinnedReward(this.#uow, command, nowMs),
      (data) => (data.initialized ? data.household.version : null),
    );
  }

  public swapRoles(command: SwapRolesCommand): DoResult<SwapRolesResult> {
    return this.#runMutation(
      (nowMs) =>
        this.#uow.runMultiJar((repo) => {
          const jar = repo.getJar(PRIMARY_JAR_ID);
          if (jar !== null) {
            assertJarActive(jar);
          }
          const members = repo.listJarMembers(PRIMARY_JAR_ID);
          if (members.length > 0) {
            assertCanSwapJarRoles(members);
          }
          const result = swapRoles(this.#uow, command, nowMs);
          if (!result.replayed) {
            repo.swapJarOwnerAndEarner(PRIMARY_JAR_ID, nowMs);
          }
          return result;
        }),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public adjustPoints(command: AdjustPointsCommand): DoResult<AdjustPointsResult> {
    return this.#runMutation(
      (nowMs) => adjustPoints(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public reversePointAdjustment(
    command: ReversePointAdjustmentCommand,
  ): DoResult<AdjustPointsResult> {
    return this.#runMutation(
      (nowMs) => reversePointAdjustment(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public setActivityReaction(
    command: SetActivityReactionCommand,
  ): DoResult<SetActivityReactionResult> {
    return this.#runMutation(
      (nowMs) => setActivityReaction(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public listActivity(limit?: number, beforeSeq?: number): DoResult<ActivityPageDto> {
    return this.#runAction(() => listActivity(this.#uow, limit, beforeSeq));
  }

  public listQuests(includeArchived?: boolean): DoResult<QuestListDto> {
    return this.#runAction(() => listQuests(this.#uow, Date.now(), includeArchived));
  }

  public createQuest(command: CreateQuestCommand): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) => createQuest(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public updateQuest(command: UpdateQuestCommand): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) => updateQuest(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public archiveQuest(command: ArchiveQuestCommand): DoResult<QuestMutationDto> {
    return this.#runMutation(
      (nowMs) => archiveQuest(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public completeQuest(command: CompleteQuestCommand): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) => completeQuest(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public approveQuest(command: ApproveQuestCommand): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) => approveQuest(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public rejectQuest(command: RejectQuestCommand): DoResult<QuestActionResult> {
    return this.#runMutation(
      (nowMs) => rejectQuest(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public listHouseRules(): DoResult<HouseRuleListDto> {
    return this.#runAction(() => listHouseRules(this.#uow));
  }

  public createHouseRule(command: CreateHouseRuleCommand): DoResult<HouseRuleMutationDto> {
    return this.#runMutation(
      (nowMs) => createHouseRule(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public updateHouseRule(command: UpdateHouseRuleCommand): DoResult<HouseRuleMutationDto> {
    return this.#runMutation(
      (nowMs) => updateHouseRule(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public deleteHouseRule(command: DeleteHouseRuleCommand): DoResult<DeleteHouseRuleDto> {
    return this.#runMutation(
      (nowMs) => deleteHouseRule(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public listMakeups(includeCleared?: boolean): DoResult<MakeupListDto> {
    return this.#runAction(() => listMakeups(this.#uow, includeCleared));
  }

  public createMakeup(command: CreateMakeupCommand): DoResult<MakeupMutationDto> {
    return this.#runMutation(
      (nowMs) => createMakeup(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public submitMakeupDone(command: SubmitMakeupDoneCommand): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) => submitMakeupDone(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public signOffMakeup(command: SignOffMakeupCommand): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) => signOffMakeup(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public sendBackMakeup(command: SendBackMakeupCommand): DoResult<MakeupActionResult> {
    return this.#runMutation(
      (nowMs) => sendBackMakeup(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public listShop(includeInactive?: boolean): DoResult<ShopDto> {
    return this.#runAction(() => listShop(this.#uow, includeInactive));
  }

  public createReward(command: CreateRewardCommand): DoResult<RewardMutationDto> {
    return this.#runMutation(
      (nowMs) => createReward(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public updateReward(command: UpdateRewardCommand): DoResult<RewardMutationDto> {
    return this.#runMutation(
      (nowMs) => updateReward(this.#uow, command, nowMs),
      (data) => data.version,
    );
  }

  public redeemReward(command: RedeemRewardCommand): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) => redeemReward(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public fulfillRedemption(command: FulfillRedemptionCommand): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) => fulfillRedemption(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public refundRedemption(command: RefundRedemptionCommand): DoResult<RedemptionActionResult> {
    return this.#runMutation(
      (nowMs) => refundRedemption(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.household.version),
    );
  }

  public listCustomThemes(): DoResult<CustomThemeListDto> {
    return this.#runAction(() => listCustomThemes(this.#uow));
  }

  public createCustomTheme(command: CreateCustomThemeCommand): DoResult<CustomThemeMutationResult> {
    return this.#runMutation(
      (nowMs) => createCustomTheme(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.version),
    );
  }

  public updateCustomTheme(command: UpdateCustomThemeCommand): DoResult<CustomThemeMutationResult> {
    return this.#runMutation(
      (nowMs) => updateCustomTheme(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.version),
    );
  }

  public deleteCustomTheme(command: DeleteCustomThemeCommand): DoResult<DeleteCustomThemeResult> {
    return this.#runMutation(
      (nowMs) => deleteCustomTheme(this.#uow, command, nowMs),
      (data) => (data.replayed ? null : data.version),
    );
  }

  public listPushSubscriptions(actorMemberId: MemberId): DoResult<PushSubscriptionListDto> {
    return this.#runAction(() => listMyPushSubscriptions(this.#uow, actorMemberId));
  }

  public registerPushSubscription(
    command: RegisterPushSubscriptionCommand,
  ): DoResult<PushSubscriptionRecord> {
    return this.#runAction(() => registerPushSubscription(this.#uow, command, Date.now()));
  }

  public unregisterPushSubscription(
    actorMemberId: MemberId,
    endpoint: string,
  ): DoResult<{ readonly deleted: boolean }> {
    return this.#runAction(() => {
      unregisterPushSubscription(this.#uow, actorMemberId, endpoint);
      return { deleted: true };
    });
  }

  public async dispatchJarEncryptedPush(
    command: DispatchJarEncryptedPushCommand,
    vapid: VapidEnvConfig,
  ): Promise<DoResult<PushDispatchResult>> {
    try {
      const delivery = createVapidPushDelivery(vapid);
      const result = await dispatchJarEncryptedPush(this.#uow, delivery, command, Date.now());
      return { ok: true, data: result };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  #runAction<T>(action: () => T): DoResult<T> {
    try {
      return { ok: true, data: action() };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  #runMutation<T>(
    action: (nowMs: number) => T,
    versionOf: (data: T) => number | null,
    jarId: string = PRIMARY_JAR_ID,
  ): DoResult<T> {
    const result = this.#runAction(() => action(Date.now()));
    if (result.ok) {
      const broadcastVersion = versionOf(result.data);
      if (broadcastVersion !== null) {
        this.#broadcastJarUpdated(jarId, broadcastVersion);
      }
    }
    return result;
  }

  #activeJarMemberIds(jarId: string): MemberId[] {
    return this.#uow.runMultiJar((repo) =>
      repo
        .listJarMembers(jarId)
        .filter((jarMember) => {
          const member = repo.getMemberById(jarMember.memberId);
          return (member?.revokedAt ?? null) === null;
        })
        .map((jarMember) => jarMember.memberId),
    );
  }

  #broadcastJarUpdated(jarId: string, version: number): void {
    const payload = JSON.stringify({ type: "jar_updated", jarId, version });
    for (const memberId of this.#activeJarMemberIds(jarId)) {
      for (const socket of this.ctx.getWebSockets(`member:${memberId}`)) {
        try {
          socket.send(payload);
        } catch (_error) {
          continue;
        }
      }
    }
  }

  #broadcastMembershipUpdated(memberIds: readonly MemberId[], revokedMemberId?: MemberId): void {
    const payload = JSON.stringify({ type: "membership_updated" });
    for (const memberId of new Set(memberIds)) {
      if (memberId === revokedMemberId) {
        continue;
      }
      for (const socket of this.ctx.getWebSockets(`member:${memberId}`)) {
        try {
          socket.send(payload);
        } catch (_error) {
          continue;
        }
      }
    }
    if (revokedMemberId !== undefined) {
      for (const socket of this.ctx.getWebSockets(`member:${revokedMemberId}`)) {
        try {
          socket.close(4003, "Membership revoked");
        } catch (_error) {
          continue;
        }
      }
    }
  }
}
