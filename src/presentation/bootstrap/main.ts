import { createApp } from "vue";
import { createActivitySessionService } from "../../application/activity/activity-session";
import { createHouseholdSessionService } from "../../application/household/household-session";
import { createPushSessionService } from "../../application/notifications/push-session";
import { createQuestSessionService } from "../../application/quests/quest-session";
import { createRewardSessionService } from "../../application/rewards/reward-session";
import { createIndexedDbKeyStore } from "../../infrastructure/crypto/indexeddb-keystore";
import { createJsQrDecoder, createQrCodeGenerator } from "../../infrastructure/crypto/qr-code";
import { createWebCryptoCipher } from "../../infrastructure/crypto/web-crypto-cipher";
import { createBrowserPushManager } from "../../infrastructure/notifications/browser-push-manager";
import { createLocalDiscreetStore } from "../../infrastructure/notifications/local-discreet-store";
import { createHttpPushClient } from "../../infrastructure/notifications/push-client";
import { createHttpActivityClient } from "../../infrastructure/sync/activity-client";
import { createHttpAuthClient } from "../../infrastructure/sync/auth-client";
import { createHttpHouseholdClient } from "../../infrastructure/sync/household-client";
import { createWebSocketLiveSync } from "../../infrastructure/sync/live-sync-client";
import { createBrowserPlatformInfo } from "../../infrastructure/sync/platform-info";
import { createHttpQuestClient } from "../../infrastructure/sync/quest-client";
import { createHttpRewardClient } from "../../infrastructure/sync/reward-client";
import App from "../shell/App.vue";
import "../styles/main.css";

const authClient = createHttpAuthClient();
const householdClient = createHttpHouseholdClient(authClient);
const activityClient = createHttpActivityClient(authClient);
const questClient = createHttpQuestClient(authClient);
const rewardClient = createHttpRewardClient(authClient);
const pushClient = createHttpPushClient(authClient);
const discreetStore = createLocalDiscreetStore();
const browserPush = createBrowserPushManager();
const liveSync = createWebSocketLiveSync(authClient);
const cipher = createWebCryptoCipher();
const keyStore = createIndexedDbKeyStore();
const platform = createBrowserPlatformInfo();
const qrGenerator = createQrCodeGenerator();
const qrDecoder = createJsQrDecoder();

const sessionService = createHouseholdSessionService({
  householdClient,
  cipher,
  keyStore,
  platform,
  createId: () => crypto.randomUUID(),
});

const activityService = createActivitySessionService({
  activityClient,
  cipher,
  createId: () => crypto.randomUUID(),
});

const questService = createQuestSessionService({
  questClient,
  cipher,
  createId: () => crypto.randomUUID(),
});

const rewardService = createRewardSessionService({
  rewardClient,
  cipher,
  createId: () => crypto.randomUUID(),
});

const pushService = createPushSessionService({
  pushClient,
  discreetStore,
  cipher,
  createId: () => crypto.randomUUID(),
});

void browserPush.registerServiceWorker();

createApp(App, {
  authClient,
  sessionService,
  activityService,
  questService,
  rewardService,
  pushService,
  browserPush,
  liveSync,
  qrGenerator,
  qrDecoder,
  platform,
}).mount("#app");
