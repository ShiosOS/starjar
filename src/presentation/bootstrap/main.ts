import { createApp } from "vue";
import { createHouseholdSessionService } from "../../application/household/household-session";
import { createIndexedDbKeyStore } from "../../infrastructure/crypto/indexeddb-keystore";
import { createJsQrDecoder, createQrCodeGenerator } from "../../infrastructure/crypto/qr-code";
import { createWebCryptoCipher } from "../../infrastructure/crypto/web-crypto-cipher";
import { createHttpAuthClient } from "../../infrastructure/sync/auth-client";
import { createHttpHouseholdClient } from "../../infrastructure/sync/household-client";
import { createBrowserPlatformInfo } from "../../infrastructure/sync/platform-info";
import App from "../shell/App.vue";
import "../styles/main.css";

const authClient = createHttpAuthClient();
const householdClient = createHttpHouseholdClient(authClient);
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
});

createApp(App, {
  authClient,
  sessionService,
  qrGenerator,
  qrDecoder,
  platform,
}).mount("#app");
