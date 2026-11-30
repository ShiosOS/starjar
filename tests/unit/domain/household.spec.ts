import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOUSEHOLD_PROFILE,
  Household,
  validateHouseholdProfile,
} from "../../../src/domain/household/household";
import { formatAad, type CipherEnvelope } from "../../../src/domain/privacy/cipher-envelope";
import { DomainError } from "../../../src/domain/shared/errors";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "AAAAAAAAAAAAAAAA",
  ct: "BBBBBBBBBBBBBBBBBBBBBBBB",
};

const UPDATED_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "CCCCCCCCCCCCCCCC",
  ct: "DDDDDDDDDDDDDDDDDDDDDDDD",
};

const SAMPLE_FINGERPRINT = "0123456789abcdef0123456789abcdef";

describe("Household aggregate & AAD formatting", () => {
  it("formats deterministic AAD strings and rejects blank components", () => {
    expect(formatAad({ entity: "household", id: "primary", field: "profile" })).toBe(
      "our-points:v1:household:primary:profile",
    );

    expect(() => formatAad({ entity: "quest", id: "", field: "payload" })).toThrow(DomainError);
    expect(() => formatAad({ entity: "quest", id: "q1", field: "  " })).toThrow(DomainError);
  });

  it("initializes a household with Assigner/Earner roles and balance 0", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      nowMs: 1_700_000_000_000,
    });

    expect(household.roleFor("partner_a")).toBe("assigner");
    expect(household.roleFor("partner_b")).toBe("earner");
    expect(household.toSnapshot()).toEqual({
      assignerSlot: "partner_a",
      balance: 0,
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "America/Los_Angeles",
      version: 1,
      updatedAt: 1_700_000_000_000,
    });
  });

  it("allows only the Assigner to update encrypted profile metadata", () => {
    const household = Household.initialize({
      assignerSlot: "partner_a",
      keyFingerprint: SAMPLE_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });

    expect(() => {
      household.updateProfile("partner_b", UPDATED_ENVELOPE, "America/New_York", 2000);
    }).toThrow(DomainError);

    household.updateProfile("partner_a", UPDATED_ENVELOPE, "America/New_York", 2000);
    const snapshot = household.toSnapshot();
    expect(snapshot.encryptedProfile).toEqual(UPDATED_ENVELOPE);
    expect(snapshot.timezone).toBe("America/New_York");
    expect(snapshot.version).toBe(2);
    expect(snapshot.updatedAt).toBe(2000);
  });

  it("validates and trims household profile display labels", () => {
    const valid = validateHouseholdProfile({
      ...DEFAULT_HOUSEHOLD_PROFILE,
      partnerAName: "  Alex  ",
      currencyName: " Stars ",
    });
    expect(valid.partnerAName).toBe("Alex");
    expect(valid.currencyName).toBe("Stars");

    expect(() =>
      validateHouseholdProfile({
        ...DEFAULT_HOUSEHOLD_PROFILE,
        currencyName: "   ",
      }),
    ).toThrow(DomainError);
  });
});
