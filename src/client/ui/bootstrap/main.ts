import { createApp } from "vue";
import { createBrowserOnlineStatus } from "../../adapters/browser-online-status";
import { createBrowserPushManager } from "../../adapters/browser-push-manager";
import { createHttpApiClient } from "../../adapters/http-api-client";
import { createIndexedDbKeyStore } from "../../adapters/indexeddb-keystore";
import { createWebSocketLiveSync } from "../../adapters/live-sync-client";
import { createLocalDiscreetStore } from "../../adapters/local-discreet-store";
import { createLocalOfflineCache } from "../../adapters/local-offline-cache";
import { createLocalPrivacyLockStore } from "../../adapters/local-privacy-lock-store";
import { createLocalThemeStore } from "../../adapters/local-theme-store";
import { createBrowserPlatformInfo } from "../../adapters/platform-info";
import { createJsQrDecoder, createQrCodeGenerator } from "../../adapters/qr-code";
import { createWebCryptoCipher } from "../../adapters/web-crypto-cipher";
import { createAppController } from "../../application/app-controller";
import { createPrivacyLockService } from "../../application/privacy-lock-service";
import App from "../shell/App.vue";
import "../styles/main.css";

const themeStore = createLocalThemeStore();
themeStore.apply(themeStore.load());

const api = createHttpApiClient();
const cipher = createWebCryptoCipher();
const browserPush = createBrowserPushManager();
const qrDecoder = createJsQrDecoder();

const controller = createAppController({
  api,
  cipher,
  keyStore: createIndexedDbKeyStore(),
  liveSync: createWebSocketLiveSync(() => api.getDevPartnerOverride()),
  offlineCache: createLocalOfflineCache(cipher),
  onlineStatus: createBrowserOnlineStatus(),
  themeStore,
  privacyLockService: createPrivacyLockService(createLocalPrivacyLockStore()),
  discreetStore: createLocalDiscreetStore(),
  qrGenerator: createQrCodeGenerator(),
  platform: createBrowserPlatformInfo(),
  createId: () => crypto.randomUUID(),
});

void browserPush.registerServiceWorker();

createApp(App, {
  controller,
  browserPush,
  qrDecoder,
}).mount("#app");
