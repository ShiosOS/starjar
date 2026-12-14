import "../styles/fonts.css";
import { createApp } from "vue";
import { PRIMARY_JAR_ID } from "../../../shared/domain/jars/jar";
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
import type {
  BrowserPushPort,
  ClientApiPort,
  KeyStorePort,
  LiveSyncPort,
  OfflineCachePort,
  OfflineQueuePort,
} from "../../application/ports";
import { createPrivacyLockService } from "../../application/privacy-lock-service";
import App from "../shell/App.vue";
import "../styles/main.css";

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

async function createRuntimePorts(cipher: ReturnType<typeof createWebCryptoCipher>): Promise<{
  readonly api: ClientApiPort;
  readonly keyStore: KeyStorePort;
  readonly liveSync: LiveSyncPort;
  readonly offlineCache: OfflineCachePort;
  readonly offlineQueue: OfflineQueuePort;
  readonly browserPush: BrowserPushPort;
  readonly demoMode: boolean;
  readonly reset?: () => Promise<void>;
}> {
  if (__DEMO_MODE__) {
    const { createDemoRuntime } = await import("../../adapters/demo-api-client");
    const demo = await createDemoRuntime({ cipher });
    return {
      api: demo.api,
      keyStore: demo.keyStore,
      liveSync: demo.liveSync,
      offlineCache: demo.offlineCache,
      offlineQueue: demo.offlineQueue,
      browserPush: demo.browserPush,
      demoMode: true,
      reset: () => demo.reset(),
    };
  }

  const api = createHttpApiClient();
  return {
    api,
    keyStore: createIndexedDbKeyStore(),
    liveSync: createWebSocketLiveSync(() => api.getDevMemberOverride()),
    offlineCache: createLocalOfflineCache(cipher),
    offlineQueue: createIndexedDbOfflineQueue(cipher),
    browserPush: createBrowserPushManager(),
    demoMode: false,
  };
}

async function boot(): Promise<void> {
  const themeStore = createLocalThemeStore();
  themeStore.apply(themeStore.load());

  const cipher = createWebCryptoCipher();
  const qrDecoder = createJsQrDecoder();
  const initialJarId = readInitialJarIdFromLocation();
  const runtime = await createRuntimePorts(cipher);

  const controller = createAppController({
    api: runtime.api,
    cipher,
    keyStore: runtime.keyStore,
    liveSync: runtime.liveSync,
    offlineCache: runtime.offlineCache,
    offlineQueue: runtime.offlineQueue,
    cacheMaintenance: createCacheMaintenance(runtime.offlineCache),
    onlineStatus: createBrowserOnlineStatus(),
    themeStore,
    privacyLockService: createPrivacyLockService(createLocalPrivacyLockStore()),
    discreetStore: createLocalDiscreetStore(),
    qrGenerator: createQrCodeGenerator(),
    platform: createBrowserPlatformInfo(),
    createId: () => crypto.randomUUID(),
  });

  if (!runtime.demoMode) {
    void runtime.browserPush.registerServiceWorker();
  }

  const resetDemo = runtime.reset;
  createApp(App, {
    controller,
    browserPush: runtime.browserPush,
    qrDecoder,
    ...(runtime.demoMode
      ? {
          demoMode: true,
          onResetDemo: async (): Promise<void> => {
            if (resetDemo !== undefined) {
              await resetDemo();
            }
            await controller.switchDevMember("member_a");
            if (controller.getState().activeJarId !== PRIMARY_JAR_ID) {
              await controller.selectJar(PRIMARY_JAR_ID);
            }
          },
        }
      : initialJarId !== undefined
        ? { initialJarId }
        : {}),
  }).mount("#app");
}

void boot();
