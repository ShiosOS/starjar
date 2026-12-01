import { describe, expect, it } from "vitest";
import {
  constantTimeEqualHex,
  defaultThemePreferenceForSystem,
  parseThemeMode,
  parseThemePreset,
  resolveThemeColorMeta,
  validateFourDigitPin,
} from "../../../src/shared/domain/device/device-preferences";

describe("Device preferences domain rules", () => {
  it("resolves distinct surface theme-color meta hex values for all 4 theme combinations", () => {
    expect(defaultThemePreferenceForSystem(true)).toEqual({ preset: "minimal", mode: "dark" });
    expect(defaultThemePreferenceForSystem(false)).toEqual({ preset: "minimal", mode: "light" });
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "dark" })).toBe("#141413");
    expect(resolveThemeColorMeta({ preset: "minimal", mode: "light" })).toBe("#faf9f7");

    const colors = new Set([
      resolveThemeColorMeta({ preset: "minimal", mode: "dark" }),
      resolveThemeColorMeta({ preset: "minimal", mode: "light" }),
      resolveThemeColorMeta({ preset: "warm", mode: "dark" }),
      resolveThemeColorMeta({ preset: "warm", mode: "light" }),
    ]);
    expect(colors.size).toBe(4);
    expect(parseThemePreset("warm")).toBe("warm");
    expect(parseThemePreset("invalid")).toBeNull();
    expect(parseThemeMode("light")).toBe("light");
    expect(parseThemeMode("sepia")).toBeNull();
  });

  it("enforces strictly 4-digit numeric PINs and constant-time hex comparison", () => {
    expect(validateFourDigitPin(" 2468 ")).toBe("2468");
    expect(() => validateFourDigitPin("123")).toThrow(/4 digits/);
    expect(() => validateFourDigitPin("12345")).toThrow(/4 digits/);
    expect(() => validateFourDigitPin("abcd")).toThrow(/4 digits/);

    expect(constantTimeEqualHex("deadbeef", "deadbeef")).toBe(true);
    expect(constantTimeEqualHex("deadbeef", "deadbeee")).toBe(false);
    expect(constantTimeEqualHex("", "")).toBe(false);
  });
});
