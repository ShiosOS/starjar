import type { AccessAuthenticatorOptions, AuthEnvConfig } from "./access-auth";
import { HouseholdDurableObject } from "./household-do";
import type { VapidEnvConfig } from "./vapid-push-adapter";
import {
  createWorkerRoutes,
  type HouseholdDoGateway,
  type WorkerAppType,
  type WorkerRouteBindings,
} from "./worker-routes";

export { HouseholdDurableObject };

const HOUSEHOLD_INSTANCE_NAME = "household-primary";

export interface WorkerEnv extends AuthEnvConfig, VapidEnvConfig {
  readonly HOUSEHOLD_DO?: DurableObjectNamespace<HouseholdDurableObject>;
}

function isHouseholdDoNamespace(
  value: unknown,
): value is DurableObjectNamespace<HouseholdDurableObject> {
  return (
    typeof value === "object" &&
    value !== null &&
    "idFromName" in value &&
    "get" in value &&
    typeof value.idFromName === "function" &&
    typeof value.get === "function"
  );
}

function resolveHouseholdGateway(env: WorkerRouteBindings): HouseholdDoGateway | null {
  const binding = env.HOUSEHOLD_DO;
  if (!isHouseholdDoNamespace(binding)) {
    return null;
  }
  const stub = binding.get(binding.idFromName(HOUSEHOLD_INSTANCE_NAME));
  return {
    checkHealth: () => stub.checkHealth(),
    getHousehold: () => stub.getHousehold(),
    initializeHousehold: (command) => stub.initializeHousehold(command),
    updateHouseholdProfile: (command) => stub.updateHouseholdProfile(command),
    swapRoles: (command) => stub.swapRoles(command),
    adjustPoints: (command) => stub.adjustPoints(command),
    listActivity: (limit, beforeSeq) => stub.listActivity(limit, beforeSeq),
    listQuests: (includeArchived) => stub.listQuests(includeArchived),
    createQuest: (command) => stub.createQuest(command),
    updateQuest: (command) => stub.updateQuest(command),
    archiveQuest: (command) => stub.archiveQuest(command),
    completeQuest: (command) => stub.completeQuest(command),
    approveQuest: (command) => stub.approveQuest(command),
    rejectQuest: (command) => stub.rejectQuest(command),
    listShop: (includeInactive) => stub.listShop(includeInactive),
    createReward: (command) => stub.createReward(command),
    updateReward: (command) => stub.updateReward(command),
    redeemReward: (command) => stub.redeemReward(command),
    fulfillRedemption: (command) => stub.fulfillRedemption(command),
    refundRedemption: (command) => stub.refundRedemption(command),
    listPushSubscriptions: (actor) => stub.listPushSubscriptions(actor),
    registerPushSubscription: (command) => stub.registerPushSubscription(command),
    unregisterPushSubscription: (actor, endpoint) =>
      stub.unregisterPushSubscription(actor, endpoint),
    dispatchEncryptedPush: (command, vapid) => stub.dispatchEncryptedPush(command, vapid),
    connectWebSocket: (request) => stub.fetch(request),
  };
}

export function createWorkerApp(authOptions: AccessAuthenticatorOptions = {}): WorkerAppType {
  return createWorkerRoutes(resolveHouseholdGateway, authOptions);
}

export default createWorkerApp();
