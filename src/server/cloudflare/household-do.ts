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
import type { SyncStateDto } from "../../shared/contracts/wire-schemas";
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
  dispatchEncryptedPush,
  listMyPushSubscriptions,
  registerPushSubscription,
  unregisterPushSubscription,
  type DispatchEncryptedPushCommand,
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
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import { DomainError, type DomainErrorCode } from "../../shared/domain/shared/errors";
import { createHealthStatus, type HealthStatus } from "../../shared/domain/shared/health";
import { SqliteHouseholdUnitOfWork } from "./sqlite-household-repository";
import { createVapidPushDelivery, type VapidEnvConfig } from "./vapid-push-adapter";

export type DoResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: DomainErrorCode; readonly message: string };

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
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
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
      (nowMs) => swapRoles(this.#uow, command, nowMs),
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

  public listPushSubscriptions(actor: MemberSlot): DoResult<PushSubscriptionListDto> {
    return this.#runAction(() => listMyPushSubscriptions(this.#uow, actor));
  }

  public registerPushSubscription(
    command: RegisterPushSubscriptionCommand,
  ): DoResult<PushSubscriptionRecord> {
    return this.#runAction(() => registerPushSubscription(this.#uow, command, Date.now()));
  }

  public unregisterPushSubscription(
    actor: MemberSlot,
    endpoint: string,
  ): DoResult<{ readonly deleted: boolean }> {
    return this.#runAction(() => {
      unregisterPushSubscription(this.#uow, actor, endpoint);
      return { deleted: true };
    });
  }

  public async dispatchEncryptedPush(
    command: DispatchEncryptedPushCommand,
    vapid: VapidEnvConfig,
  ): Promise<DoResult<PushDispatchResult>> {
    try {
      const delivery = createVapidPushDelivery(vapid);
      const result = await dispatchEncryptedPush(this.#uow, delivery, command, Date.now());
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
  ): DoResult<T> {
    const result = this.#runAction(() => action(Date.now()));
    if (result.ok) {
      const broadcastVersion = versionOf(result.data);
      if (broadcastVersion !== null) {
        this.#broadcastStateUpdated(broadcastVersion);
      }
    }
    return result;
  }

  #broadcastStateUpdated(version: number): void {
    const payload = JSON.stringify({ type: "state_updated", version });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch (_error) {
        continue;
      }
    }
  }
}
