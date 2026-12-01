import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISCREET_CONFIG,
  isWithinQuietHours,
  resolveNotificationDisplay,
  shouldDeliverPush,
  validateDiscreetConfig,
  validateQuietHours,
  type PushSubscriptionRecord,
} from "../../../src/shared/domain/notifications/notification-event";
import { DomainError } from "../../../src/shared/domain/shared/errors";

describe("Notifications domain policy (Discreet Mode, Quiet Hours & Server Event Filtering)", () => {
  const sampleSub: PushSubscriptionRecord = {
    id: "sub-1",
    memberSlot: "member_b",
    endpoint: "https://push.example.com/sub/1",
    p256dh: "BKey123456",
    auth: "Auth123456",
    enabledEvents: ["quest_approved", "points_adjusted"],
    quietStartMinutes: null,
    quietEndMinutes: null,
    timezone: null,
    createdAt: 1000,
    lastSeenAt: 1000,
  };

  it("filters notifications server-side by enabled_events while always allowing test_push", () => {
    expect(shouldDeliverPush(sampleSub, "quest_approved")).toBe(true);
    expect(shouldDeliverPush(sampleSub, "points_adjusted")).toBe(true);
    expect(shouldDeliverPush(sampleSub, "reward_redeemed")).toBe(false);
    expect(shouldDeliverPush(sampleSub, "role_swapped")).toBe(false);
    expect(shouldDeliverPush(sampleSub, "test_push")).toBe(true);
  });

  it("validates quiet hours all-or-nothing rules, minute bounds, and IANA timezones", () => {
    expect(
      validateQuietHours({ quietStartMinutes: null, quietEndMinutes: null, timezone: null }),
    ).toEqual({
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });

    expect(
      validateQuietHours({
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 7 * 60,
        timezone: "  America/Los_Angeles  ",
      }),
    ).toEqual({
      quietStartMinutes: 1320,
      quietEndMinutes: 420,
      timezone: "America/Los_Angeles",
    });

    expect(() =>
      validateQuietHours({ quietStartMinutes: 1320, quietEndMinutes: null, timezone: "UTC" }),
    ).toThrow(DomainError);
    expect(() =>
      validateQuietHours({ quietStartMinutes: -1, quietEndMinutes: 420, timezone: "UTC" }),
    ).toThrow(DomainError);
    expect(() =>
      validateQuietHours({ quietStartMinutes: 1440, quietEndMinutes: 420, timezone: "UTC" }),
    ).toThrow(DomainError);
    expect(() =>
      validateQuietHours({
        quietStartMinutes: 1320,
        quietEndMinutes: 420,
        timezone: "Mars/Olympus_Mons",
      }),
    ).toThrow(DomainError);
  });

  it("evaluates overnight and same-day quiet hours across IANA timezones and DST", () => {
    const overnightUtc = {
      quietStartMinutes: 22 * 60,
      quietEndMinutes: 7 * 60,
      timezone: "UTC",
    };
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 10, 30, 21, 59))).toBe(false);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 10, 30, 22, 0))).toBe(true);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 10, 30, 23, 30))).toBe(true);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 11, 1, 0, 0))).toBe(true);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 11, 1, 2, 0))).toBe(true);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 11, 1, 6, 59))).toBe(true);
    expect(isWithinQuietHours(overnightUtc, Date.UTC(2026, 11, 1, 7, 0))).toBe(false);

    const sameDay = {
      quietStartMinutes: 13 * 60,
      quietEndMinutes: 15 * 60,
      timezone: "UTC",
    };
    expect(isWithinQuietHours(sameDay, Date.UTC(2026, 10, 30, 12, 59))).toBe(false);
    expect(isWithinQuietHours(sameDay, Date.UTC(2026, 10, 30, 13, 0))).toBe(true);
    expect(isWithinQuietHours(sameDay, Date.UTC(2026, 10, 30, 14, 59))).toBe(true);
    expect(isWithinQuietHours(sameDay, Date.UTC(2026, 10, 30, 15, 0))).toBe(false);

    // Equal start and end disables quiet hours
    expect(
      isWithinQuietHours(
        { quietStartMinutes: 600, quietEndMinutes: 600, timezone: "UTC" },
        Date.UTC(2026, 10, 30, 10, 0),
      ),
    ).toBe(false);

    // America/Los_Angeles: PST (-8) in Dec vs PDT (-7) in Jul
    const laSub: PushSubscriptionRecord = {
      ...sampleSub,
      quietStartMinutes: 22 * 60,
      quietEndMinutes: 7 * 60,
      timezone: "America/Los_Angeles",
    };
    // 2026-12-01 06:30 UTC = 22:30 PST (inside quiet hours)
    const pstQuiet = Date.UTC(2026, 11, 1, 6, 30);
    // 2026-12-01 16:00 UTC = 08:00 PST (outside quiet hours)
    const pstAwake = Date.UTC(2026, 11, 1, 16, 0);
    // 2026-07-01 05:30 UTC = 22:30 PDT (inside quiet hours during DST)
    const pdtQuiet = Date.UTC(2026, 6, 1, 5, 30);
    expect(isWithinQuietHours(laSub, pstQuiet)).toBe(true);
    expect(isWithinQuietHours(laSub, pstAwake)).toBe(false);
    expect(isWithinQuietHours(laSub, pdtQuiet)).toBe(true);

    // Asia/Tokyo (+9): 2026-12-01 14:30 UTC = 23:30 JST (inside quiet hours)
    const tokyoQuiet = {
      quietStartMinutes: 22 * 60,
      quietEndMinutes: 7 * 60,
      timezone: "Asia/Tokyo",
    };
    expect(isWithinQuietHours(tokyoQuiet, Date.UTC(2026, 11, 1, 14, 30))).toBe(true);
    expect(isWithinQuietHours(tokyoQuiet, Date.UTC(2026, 11, 1, 22, 0))).toBe(false);

    // shouldDeliverPush suppresses regular events in quiet hours, delivers outside, and always allows test_push
    expect(shouldDeliverPush(laSub, "quest_approved", pstQuiet)).toBe(false);
    expect(shouldDeliverPush(laSub, "quest_approved", pstAwake)).toBe(true);
    expect(shouldDeliverPush(laSub, "test_push", pstQuiet)).toBe(true);
  });

  it("shows decrypted rich content when Discreet Mode is OFF and falls back to custom cover text when ON or key unavailable", () => {
    const decrypted = {
      title: "Quest Approved (+25 ⭐)",
      body: "Cook Dinner Together was approved!",
      url: "/",
    };

    expect(
      resolveNotificationDisplay({
        discreet: { enabled: false, coverTitle: "Calendar", coverBody: "Event reminder" },
        decrypted,
      }),
    ).toEqual({
      title: "Quest Approved (+25 ⭐)",
      body: "Cook Dinner Together was approved!",
      url: "/",
    });

    // Discreet ON masks decrypted content
    expect(
      resolveNotificationDisplay({
        discreet: { enabled: true, coverTitle: "Calendar", coverBody: "Event reminder" },
        decrypted,
      }),
    ).toEqual({
      title: "Calendar",
      body: "Event reminder",
      url: "/",
    });

    // Key unavailable / decryption failed still shows neutral cover text (iOS APNs compliance)
    expect(
      resolveNotificationDisplay({
        discreet: DEFAULT_DISCREET_CONFIG,
        decrypted: null,
      }),
    ).toEqual({
      title: DEFAULT_DISCREET_CONFIG.coverTitle,
      body: DEFAULT_DISCREET_CONFIG.coverBody,
      url: "/",
    });
  });

  it("validates customizable cover title and body", () => {
    expect(
      validateDiscreetConfig({
        enabled: true,
        coverTitle: "  Daily Notes  ",
        coverBody: "  You have a new note  ",
      }),
    ).toEqual({
      enabled: true,
      coverTitle: "Daily Notes",
      coverBody: "You have a new note",
    });

    expect(() =>
      validateDiscreetConfig({ enabled: true, coverTitle: "   ", coverBody: "ok" }),
    ).toThrow(DomainError);
  });
});
