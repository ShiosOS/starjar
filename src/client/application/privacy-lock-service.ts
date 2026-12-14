import {
  constantTimeEqualHex,
  validateFourDigitPin,
  type PrivacyLockConfig,
} from "../../shared/domain/device/device-preferences";
import type { PrivacyLockPort } from "./ports";

export interface PrivacyLockService {
  loadConfig(): Promise<PrivacyLockConfig>;
  enablePin(pin: string, blurOnBackground: boolean): Promise<PrivacyLockConfig>;
  disablePin(): Promise<PrivacyLockConfig>;
  setBlurOnBackground(enabled: boolean): Promise<PrivacyLockConfig>;
  verifyPin(pin: string): Promise<boolean>;
}

export function createPrivacyLockService(port: PrivacyLockPort): PrivacyLockService {
  return {
    loadConfig(): Promise<PrivacyLockConfig> {
      return port.load();
    },

    async enablePin(pin: string, blurOnBackground: boolean): Promise<PrivacyLockConfig> {
      const validPin = validateFourDigitPin(pin);
      const saltHex = port.generateSaltHex();
      const hashHex = await port.hashPin(validPin, saltHex);
      const next: PrivacyLockConfig = {
        pinEnabled: true,
        pinSaltHex: saltHex,
        pinHashHex: hashHex,
        blurOnBackground,
      };
      await port.save(next);
      return next;
    },

    async disablePin(): Promise<PrivacyLockConfig> {
      const current = await port.load();
      const next: PrivacyLockConfig = {
        pinEnabled: false,
        pinSaltHex: null,
        pinHashHex: null,
        blurOnBackground: current.blurOnBackground,
      };
      await port.save(next);
      return next;
    },

    async setBlurOnBackground(enabled: boolean): Promise<PrivacyLockConfig> {
      const current = await port.load();
      const next: PrivacyLockConfig = {
        ...current,
        blurOnBackground: enabled,
      };
      await port.save(next);
      return next;
    },

    async verifyPin(pin: string): Promise<boolean> {
      const current = await port.load();
      if (!current.pinEnabled || current.pinSaltHex === null || current.pinHashHex === null) {
        return true;
      }
      let validPin: string;
      try {
        validPin = validateFourDigitPin(pin);
      } catch (_error) {
        return false;
      }
      const candidateHash = await port.hashPin(validPin, current.pinSaltHex);
      return constantTimeEqualHex(candidateHash, current.pinHashHex);
    },
  };
}
