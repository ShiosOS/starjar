import { describe, expect, it } from "vitest";
import { formatAad, type CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../../src/shared/domain/shared/errors";
import {
  createCustomThemeRecord,
  MAX_HOUSEHOLD_CUSTOM_THEMES,
  updateCustomThemeRecord,
  validateCustomThemeId,
} from "../../../src/shared/domain/themes/custom-theme";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "dGhlbWVfaXZfMQ",
  ct: "dGhlbWVfY3RfMQ",
};

const UPDATED_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "dGhlbWVfaXZfMg",
  ct: "dGhlbWVfY3RfMg",
};

describe("CustomTheme domain helpers & theme AAD", () => {
  it("formats theme AAD consistently", () => {
    expect(formatAad({ entity: "theme", id: "t1", field: "payload" })).toBe(
      "starjar:v1:theme:t1:payload",
    );
  });

  it("validates custom theme IDs and trims surrounding whitespace", () => {
    expect(validateCustomThemeId("  theme-sunset-1  ")).toBe("theme-sunset-1");
    expect(validateCustomThemeId("a".repeat(64))).toBe("a".repeat(64));

    expect(() => validateCustomThemeId("")).toThrow(DomainError);
    expect(() => validateCustomThemeId("   ")).toThrow(DomainError);
    expect(() => validateCustomThemeId("a".repeat(65))).toThrow(DomainError);
  });

  it("creates and updates custom theme snapshots deterministically", () => {
    const created = createCustomThemeRecord({
      id: "  theme-warm-hearth  ",
      encryptedPayload: SAMPLE_ENVELOPE,
      createdBy: "member_b",
      nowMs: 10_000,
    });
    expect(created).toEqual({
      id: "theme-warm-hearth",
      encryptedPayload: SAMPLE_ENVELOPE,
      createdBy: "member_b",
      createdAt: 10_000,
      updatedAt: 10_000,
    });

    const updated = updateCustomThemeRecord({
      existing: created,
      encryptedPayload: UPDATED_ENVELOPE,
      nowMs: 25_000,
    });
    expect(updated).toEqual({
      id: "theme-warm-hearth",
      encryptedPayload: UPDATED_ENVELOPE,
      createdBy: "member_b",
      createdAt: 10_000,
      updatedAt: 25_000,
    });
    expect(MAX_HOUSEHOLD_CUSTOM_THEMES).toBe(50);
  });
});
