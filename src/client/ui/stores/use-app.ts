import { inject, onUnmounted, provide, shallowRef, type InjectionKey, type ShallowRef } from "vue";
import type { AppController, AppStateSnapshot } from "../../application/app-controller";
import type { BrowserPushPort, QrDecoderPort } from "../../application/ports";

export interface AppRuntimeContext {
  readonly controller: AppController;
  readonly state: ShallowRef<AppStateSnapshot>;
  readonly browserPush: BrowserPushPort;
  readonly qrDecoder: QrDecoderPort;
}

const APP_CONTEXT_KEY: InjectionKey<AppRuntimeContext> = Symbol("our-points-app-context");

export function provideAppController(input: {
  readonly controller: AppController;
  readonly browserPush: BrowserPushPort;
  readonly qrDecoder: QrDecoderPort;
}): AppRuntimeContext {
  const state = shallowRef<AppStateSnapshot>(input.controller.getState());
  const unsubscribe = input.controller.subscribe((next) => {
    state.value = next;
  });
  onUnmounted(() => {
    unsubscribe();
  });

  const ctx: AppRuntimeContext = {
    controller: input.controller,
    state,
    browserPush: input.browserPush,
    qrDecoder: input.qrDecoder,
  };
  provide(APP_CONTEXT_KEY, ctx);
  return ctx;
}

export function useApp(): AppRuntimeContext {
  const ctx = inject(APP_CONTEXT_KEY);
  if (ctx === undefined) {
    throw new Error("useApp() must be called inside a component under App.vue.");
  }
  return ctx;
}
