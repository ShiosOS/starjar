import { describe, expect, it } from "vitest";
import type { PrivacyLockPort } from "../../../src/application/device/device-ports";
import { createPrivacyLockService } from "../../../src/application/device/privacy-lock-service";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  type PrivacyLockConfig,
} from "../../../src/domain/device/device-preferences";

describe("PrivacyLockService", () => {
  it("stores salted PIN hash, accepts valid PIN, rejects wrong PIN, and preserves blur setting on disable", async () => {
    let saved: PrivacyLockConfig = DEFAULT_PRIVACY_LOCK_CONFIG;
    const port: PrivacyLockPort = {
      load: () => Promise.resolve(saved),
      save: (cfg) => {
        saved = cfg;
        return Promise.resolve();
      },
      generateSaltHex: () => "a1b2c3d4e5f60718",
      hashPin: (pin, salt) => Promise.resolve(`hash:${salt}:${pin}`),
    };

    const service = createPrivacyLockService(port);
    const enabled = await service.enablePin("4829", true);
    expect(enabled.pinEnabled).toBe(true);
    expect(enabled.blurOnBackground).toBe(true);
    expect(enabled.pinHashHex).not.toBe("4829");

    expect(await service.verifyPin("4829")).toBe(true);
    expect(await service.verifyPin("0000")).toBe(false);
    expect(await service.verifyPin("12")).toBe(false);

    const disabled = await service.disablePin();
    expect(disabled.pinEnabled).toBe(false);
    expect(disabled.pinHashHex).toBeNull();
    expect(disabled.blurOnBackground).toBe(true);
  });
});
