import { createApp } from "vue";
import { createHttpAuthClient } from "../../infrastructure/sync/auth-client";
import { createHttpHealthClient } from "../../infrastructure/sync/health-client";
import App from "../shell/App.vue";
import "../styles/main.css";

const healthClient = createHttpHealthClient();
const authClient = createHttpAuthClient();
createApp(App, { healthClient, authClient }).mount("#app");
