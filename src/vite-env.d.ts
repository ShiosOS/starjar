/// <reference types="vite/client" />

declare const __APP_VERSION__: string | undefined;
declare const __DEMO_MODE__: boolean;

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>;
  export default component;
}
