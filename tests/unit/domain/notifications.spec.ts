import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISCREET_CONFIG,
  resolveNotificationDisplay,
  shouldDeliverPush,
  validateDiscreetConfig,
  type PushSubscriptionRecord,
} from "../../../src/shared/domain/notifications/notification-event";
import { DomainError } from "../../../src/shared/domain/shared/errors";

describe("Notifications domain policy (Discreet Mode & Server Event Filtering)", () => {
  const sampleSub: PushSubscriptionRecord = {
    id: "sub-1",
    partnerSlot: "partner_b",
    endpoint: "https://push.example.com/sub/1",
    p256dh: "BKey123456",
    auth: "Auth123456",
    enabledEvents: ["quest_approved", "points_adjusted"],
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
