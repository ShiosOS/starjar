import { createApp } from "vue";
import { createHttpHealthClient } from "../../infrastructure/sync/health-client";
import App from "../shell/App.vue";
import "../styles/main.css";

const healthClient = createHttpHealthClient();
createApp(App, { healthClient }).mount("#app");
