import { describe, expect, it } from "vitest";
import {
  actorSlotForJarRole,
  assertCanSwapJarRoles,
  assertJarActive,
  assertJarEarner,
  assertJarOrganizer,
  assertJarOwner,
  assertMemberCanInvite,
  assertMemberIsAdmin,
  assignerSlotForJar,
  canMemberInvite,
  canSwapJarRoles,
  createJarSnapshot,
  isJarOrganizerRole,
  normalizeMemberEmail,
  parseJarRole,
  parseJarStatus,
  PRIMARY_JAR_ID,
  validateJarId,
  validateJarTimezone,
  validateMemberId,
  type InstanceMember,
  type JarMember,
} from "../../../src/shared/domain/jars/jar";
import { DomainError } from "../../../src/shared/domain/shared/errors";

const SAMPLE_ENVELOPE = {
  v: 1 as const,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

const VALID_FINGERPRINT = "0123456789abcdef0123456789abcdef";

function expectDomainError(fn: () => unknown, code: DomainError["code"]): void {
  try {
    fn();
    expect.unreachable(`Expected DomainError(${code})`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    if (error instanceof DomainError) {
      expect(error.code).toBe(code);
    }
  }
}

describe("Multi-Jar & instance member domain invariants", () => {
  const activeAdmin: InstanceMember = {
    id: "admin-1",
    email: "admin@example.com",
    isAdmin: true,
    canCreateJars: true,
    invitedBy: null,
    createdAt: 1000,
    revokedAt: null,
  };

  const jarCreator: InstanceMember = {
    id: "bob",
    email: "bob@example.com",
    isAdmin: false,
    canCreateJars: true,
    invitedBy: "admin-1",
    createdAt: 2000,
    revokedAt: null,
  };

  const restrictedEarner: InstanceMember = {
    id: "charlie",
    email: "charlie@example.com",
    isAdmin: false,
    canCreateJars: false,
    invitedBy: "bob",
    createdAt: 3000,
    revokedAt: null,
  };

  const revokedAdmin: InstanceMember = {
    ...activeAdmin,
    id: "admin-revoked",
    revokedAt: 4000,
  };

  it("parses Jar roles/statuses and validates emails, IDs, and timezones", () => {
    expect(PRIMARY_JAR_ID).toBe("jar-primary");
    expect(parseJarRole("owner")).toBe("owner");
    expect(parseJarRole("organizer")).toBe("organizer");
    expect(parseJarRole("earner")).toBe("earner");
    expect(parseJarRole("guest")).toBeNull();

    expect(parseJarStatus("active")).toBe("active");
    expect(parseJarStatus("archived")).toBe("archived");
    expect(parseJarStatus("deleted")).toBeNull();

    expect(normalizeMemberEmail("  Alice@Example.COM ")).toBe("alice@example.com");
    expectDomainError(() => normalizeMemberEmail(""), "INVALID_INPUT");
    expectDomainError(() => normalizeMemberEmail("not-an-email"), "INVALID_INPUT");
    expectDomainError(() => normalizeMemberEmail("a@@b.com"), "INVALID_INPUT");
    expectDomainError(() => normalizeMemberEmail("a@b"), "INVALID_INPUT");
    expectDomainError(() => normalizeMemberEmail("a @b.com"), "INVALID_INPUT");
    expectDomainError(() => normalizeMemberEmail("a@.b.com"), "INVALID_INPUT");

    expect(validateJarId("  jar-1  ")).toBe("jar-1");
    expectDomainError(() => validateJarId("   "), "INVALID_INPUT");
    expectDomainError(() => validateJarId("x".repeat(65)), "INVALID_INPUT");

    expect(validateMemberId(" member-1 ")).toBe("member-1");
    expectDomainError(() => validateMemberId(""), "INVALID_INPUT");
    expectDomainError(() => validateMemberId("m".repeat(65)), "INVALID_INPUT");

    expect(validateJarTimezone(" America/Los_Angeles ")).toBe("America/Los_Angeles");
    expectDomainError(() => validateJarTimezone(""), "INVALID_INPUT");
    expectDomainError(() => validateJarTimezone("T".repeat(65)), "INVALID_INPUT");
  });

  it("enforces member invite and admin permissions", () => {
    expect(canMemberInvite(activeAdmin)).toBe(true);
    expect(canMemberInvite(jarCreator)).toBe(true);
    expect(canMemberInvite(restrictedEarner)).toBe(false);
    expect(canMemberInvite(revokedAdmin)).toBe(false);

    expect(() => {
      assertMemberCanInvite(activeAdmin);
      assertMemberCanInvite(jarCreator);
    }).not.toThrow();
    expectDomainError(() => {
      assertMemberCanInvite(restrictedEarner);
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertMemberCanInvite(revokedAdmin);
    }, "UNAUTHORIZED_ROLE");

    expect(() => {
      assertMemberIsAdmin(activeAdmin);
    }).not.toThrow();
    expectDomainError(() => {
      assertMemberIsAdmin(jarCreator);
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertMemberIsAdmin(revokedAdmin);
    }, "UNAUTHORIZED_ROLE");
  });

  it("enforces Jar owner, organizer, earner, and active status guards", () => {
    expect(isJarOrganizerRole("owner")).toBe(true);
    expect(isJarOrganizerRole("organizer")).toBe(true);
    expect(isJarOrganizerRole("earner")).toBe(false);

    expect(() => {
      assertJarOrganizer("owner");
      assertJarOrganizer("organizer");
      assertJarOwner("owner");
      assertJarEarner("earner");
    }).not.toThrow();

    expectDomainError(() => {
      assertJarOrganizer("earner");
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertJarOwner("organizer");
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertJarOwner("earner");
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertJarEarner("owner");
    }, "UNAUTHORIZED_ROLE");
    expectDomainError(() => {
      assertJarEarner("organizer");
    }, "UNAUTHORIZED_ROLE");

    const activeJar = createJarSnapshot({
      id: "jar-kids",
      ownerMemberId: "mom",
      earnerMemberId: "kid",
      keyFingerprint: VALID_FINGERPRINT,
      encryptedProfile: SAMPLE_ENVELOPE,
      timezone: "UTC",
      nowMs: 1000,
    });
    expect(() => {
      assertJarActive(activeJar);
    }).not.toThrow();

    const archivedJar = { ...activeJar, status: "archived" as const };
    expectDomainError(() => {
      assertJarActive(archivedJar);
    }, "INVALID_STATE_TRANSITION");
  });

  it("allows role swap strictly on 1-on-1 Jars and blocks multi-organizer Jars", () => {
    const oneOnOne: readonly JarMember[] = [
      { jarId: "jar-1", memberId: "alice", role: "owner", createdAt: 1000 },
      { jarId: "jar-1", memberId: "bob", role: "earner", createdAt: 1000 },
    ];
    const multiOrganizer: readonly JarMember[] = [
      { jarId: "jar-2", memberId: "mom", role: "owner", createdAt: 1000 },
      { jarId: "jar-2", memberId: "dad", role: "organizer", createdAt: 1000 },
      { jarId: "jar-2", memberId: "kid", role: "earner", createdAt: 1000 },
    ];
    const malformedTwoOrganizers: readonly JarMember[] = [
      { jarId: "jar-3", memberId: "mom", role: "owner", createdAt: 1000 },
      { jarId: "jar-3", memberId: "dad", role: "organizer", createdAt: 1000 },
    ];

    expect(canSwapJarRoles(oneOnOne)).toBe(true);
    expect(canSwapJarRoles(multiOrganizer)).toBe(false);
    expect(canSwapJarRoles(malformedTwoOrganizers)).toBe(false);
    expect(canSwapJarRoles(oneOnOne.slice(0, 1))).toBe(false);

    expect(() => {
      assertCanSwapJarRoles(oneOnOne);
    }).not.toThrow();
    expectDomainError(() => {
      assertCanSwapJarRoles(multiOrganizer);
    }, "INVALID_STATE_TRANSITION");
  });

  it("maps Jar roles to legacy MemberSlots and validates Jar creation inputs", () => {
    expect(assignerSlotForJar({ ownerMemberId: "mom" })).toBe("member_a");
    expect(assignerSlotForJar({ ownerMemberId: "member_a" })).toBe("member_a");
    expect(assignerSlotForJar({ ownerMemberId: "member_b" })).toBe("member_b");

    expect(actorSlotForJarRole({ ownerMemberId: "mom" }, "owner")).toBe("member_a");
    expect(actorSlotForJarRole({ ownerMemberId: "mom" }, "organizer")).toBe("member_a");
    expect(actorSlotForJarRole({ ownerMemberId: "mom" }, "earner")).toBe("member_b");

    expect(actorSlotForJarRole({ ownerMemberId: "member_b" }, "owner")).toBe("member_b");
    expect(actorSlotForJarRole({ ownerMemberId: "member_b" }, "earner")).toBe("member_a");

    expectDomainError(
      () =>
        createJarSnapshot({
          id: "jar-self",
          ownerMemberId: "alice",
          earnerMemberId: "alice",
          keyFingerprint: VALID_FINGERPRINT,
          encryptedProfile: SAMPLE_ENVELOPE,
          timezone: "UTC",
          nowMs: 1000,
        }),
      "INVALID_INPUT",
    );
  });
});
