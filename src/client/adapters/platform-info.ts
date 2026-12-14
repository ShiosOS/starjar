import type { PlatformInfoPort } from "../application/ports";

function hasStandaloneNavigatorFlag(nav: Navigator): boolean {
  if (!("standalone" in nav)) {
    return false;
  }
  const descriptor = Object.getOwnPropertyDescriptor(nav, "standalone");
  if (descriptor?.value === true) {
    return true;
  }
  const proto: unknown = Object.getPrototypeOf(nav);
  if (proto !== null && typeof proto === "object" && "standalone" in proto) {
    const protoDescriptor = Object.getOwnPropertyDescriptor(proto, "standalone");
    if (protoDescriptor?.get !== undefined) {
      return protoDescriptor.get.call(nav) === true;
    }
  }
  return false;
}

export function createBrowserPlatformInfo(): PlatformInfoPort {
  return {
    isIosNonStandalone(): boolean {
      const ua = window.navigator.userAgent;
      const isIosDevice =
        /iPad|iPhone|iPod/i.test(ua) ||
        (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
      if (!isIosDevice) {
        return false;
      }
      const isDisplayStandalone = window.matchMedia("(display-mode: standalone)").matches;
      const isNavigatorStandalone = hasStandaloneNavigatorFlag(window.navigator);
      return !isDisplayStandalone && !isNavigatorStandalone;
    },

    detectTimezone(): string {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return tz.length > 0 ? tz : "UTC";
      } catch (_error) {
        return "UTC";
      }
    },

    getAppVersion(): string {
      return typeof __APP_VERSION__ === "string" && __APP_VERSION__.length > 0
        ? __APP_VERSION__
        : "1.0.0";
    },
  };
}
