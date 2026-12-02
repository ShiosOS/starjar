import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/quicksand/500.css";
import "@fontsource/quicksand/600.css";
import "@fontsource/quicksand/700.css";
import { createApp } from "vue";
import { createBrowserOnlineStatus } from "../../adapters/browser-online-status";
import { createBrowserPushManager } from "../../adapters/browser-push-manager";
import { createCacheMaintenance } from "../../adapters/cache-maintenance";
import { createHttpApiClient } from "../../adapters/http-api-client";
import { createIndexedDbKeyStore } from "../../adapters/indexeddb-keystore";
import { createIndexedDbOfflineQueue } from "../../adapters/indexeddb-offline-queue";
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
const offlineCache = createLocalOfflineCache(cipher);

const controller = createAppController({
  api,
  cipher,
  keyStore: createIndexedDbKeyStore(),
  liveSync: createWebSocketLiveSync(() => api.getDevMemberOverride()),
  offlineCache,
  offlineQueue: createIndexedDbOfflineQueue(cipher),
  cacheMaintenance: createCacheMaintenance(offlineCache),
  onlineStatus: createBrowserOnlineStatus(),
  themeStore,
  privacyLockService: createPrivacyLockService(createLocalPrivacyLockStore()),
  discreetStore: createLocalDiscreetStore(),
  qrGenerator: createQrCodeGenerator(),
  platform: createBrowserPlatformInfo(),
  createId: () => crypto.randomUUID(),
});

function readInitialJarIdFromLocation(): string | undefined {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("jar")?.trim();
  if (raw === undefined || raw.length === 0) {
    return undefined;
  }
  params.delete("jar");
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch.length > 0 ? `?${nextSearch}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return raw;
}

const initialJarId = readInitialJarIdFromLocation();

void browserPush.registerServiceWorker();

createApp(App, {
  controller,
  browserPush,
  qrDecoder,
  ...(initialJarId !== undefined ? { initialJarId } : {}),
}).mount("#app");
