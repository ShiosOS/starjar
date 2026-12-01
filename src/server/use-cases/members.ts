import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import {
  assertMemberCanInvite,
  assertMemberIsAdmin,
  normalizeMemberEmail,
  validateMemberId,
  type InstanceMember,
  type MemberId,
} from "../../shared/domain/jars/jar";
import { DomainError } from "../../shared/domain/shared/errors";
import type { MultiJarRepository, MultiJarUnitOfWork } from "./household-repository";

export type AuthIdentity =
  | { readonly kind: "email"; readonly email: string; readonly devMode: boolean }
  | { readonly kind: "member_id"; readonly memberId: MemberId; readonly devMode: boolean };

export interface BootstrapMembersConfig {
  readonly adminEmail?: string | undefined;
  readonly memberAEmail?: string | undefined;
  readonly memberBEmail?: string | undefined;
  readonly devMode: boolean;
}

export interface MemberListDto {
  readonly members: readonly InstanceMember[];
}

export interface MemberMutationDto {
  readonly member: InstanceMember;
}

export interface InviteMemberCommand {
  readonly actorMemberId: MemberId;
  readonly newMemberId: MemberId;
  readonly email: string;
  readonly canCreateJars?: boolean;
}

export interface UpdateMemberCommand {
  readonly actorMemberId: MemberId;
  readonly targetMemberId: MemberId;
  readonly canCreateJars: boolean;
}

export interface RevokeMemberCommand {
  readonly actorMemberId: MemberId;
  readonly targetMemberId: MemberId;
}

function tryNormalizeEmail(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") {
    return null;
  }
  try {
    return normalizeMemberEmail(raw);
  } catch (_error) {
    return null;
  }
}

function seedBootstrapMember(
  repo: MultiJarRepository,
  id: MemberId,
  email: string,
  isAdmin: boolean,
  canCreateJars: boolean,
  nowMs: number,
): void {
  const existingByEmail = repo.getMemberByEmail(email);
  if (existingByEmail !== null) {
    if (isAdmin && !existingByEmail.isAdmin && existingByEmail.revokedAt === null) {
      repo.saveMember({
        ...existingByEmail,
        isAdmin: true,
        canCreateJars: true,
      });
    }
    return;
  }
  if (repo.getMemberById(id) !== null) {
    return;
  }
  repo.saveMember({
    id,
    email,
    isAdmin,
    canCreateJars,
    invitedBy: null,
    createdAt: nowMs,
    revokedAt: null,
  });
}

function ensureBootstrapMembers(
  repo: MultiJarRepository,
  config: BootstrapMembersConfig,
  nowMs: number,
): void {
  const adminEmail = tryNormalizeEmail(config.adminEmail);
  const memberAEmail = tryNormalizeEmail(config.memberAEmail);
  const memberBEmail = tryNormalizeEmail(config.memberBEmail);

  if (adminEmail !== null && memberAEmail !== null && adminEmail !== memberAEmail) {
    seedBootstrapMember(repo, "member_a", memberAEmail, false, true, nowMs);
    seedBootstrapMember(repo, "member_admin", adminEmail, true, true, nowMs);
  } else if (adminEmail !== null) {
    seedBootstrapMember(repo, "member_a", adminEmail, true, true, nowMs);
  } else if (memberAEmail !== null) {
    seedBootstrapMember(repo, "member_a", memberAEmail, true, true, nowMs);
  }

  if (memberBEmail !== null && memberBEmail !== memberAEmail && memberBEmail !== adminEmail) {
    seedBootstrapMember(repo, "member_b", memberBEmail, false, false, nowMs);
  }

  if (config.devMode) {
    seedBootstrapMember(repo, "member_a", "member-a@dev.local", true, true, nowMs);
    seedBootstrapMember(repo, "member_b", "member-b@dev.local", false, false, nowMs);
  }
}

function requireActiveActor(repo: MultiJarRepository, actorMemberId: MemberId): InstanceMember {
  const actor = repo.getMemberById(actorMemberId);
  if (actor?.revokedAt !== null) {
    throw new DomainError("UNAUTHORIZED_ROLE", "Active member account required.");
  }
  return actor;
}

export function bootstrapAndResolveMember(
  uow: MultiJarUnitOfWork,
  identity: AuthIdentity,
  config: BootstrapMembersConfig,
  nowMs: number,
): AuthenticatedMember | null {
  return uow.runMultiJar((repo) => {
    ensureBootstrapMembers(repo, config, nowMs);
    const member =
      identity.kind === "email"
        ? repo.getMemberByEmail(identity.email)
        : repo.getMemberById(identity.memberId);
    if (member?.revokedAt !== null) {
      return null;
    }
    return {
      slot: member.id === "member_b" ? "member_b" : "member_a",
      devMode: identity.devMode,
      memberId: member.id,
      email: member.email,
      isAdmin: member.isAdmin,
      canCreateJars: member.canCreateJars,
    };
  });
}

export function listInstanceMembers(
  uow: MultiJarUnitOfWork,
  actorMemberId: MemberId,
): MemberListDto {
  return uow.runMultiJar((repo) => {
    const actor = requireActiveActor(repo, actorMemberId);
    assertMemberCanInvite(actor);
    return {
      members: repo.listMembers(actor.isAdmin),
    };
  });
}

export function inviteInstanceMember(
  uow: MultiJarUnitOfWork,
  command: InviteMemberCommand,
  nowMs: number,
): MemberMutationDto {
  return uow.runMultiJar((repo) => {
    const actor = requireActiveActor(repo, command.actorMemberId);
    assertMemberCanInvite(actor);

    const requestedCanCreateJars = command.canCreateJars ?? false;
    if (requestedCanCreateJars && !actor.isAdmin) {
      throw new DomainError(
        "UNAUTHORIZED_ROLE",
        "Only an Admin can grant Jar creation permission.",
      );
    }

    const email = normalizeMemberEmail(command.email);
    const existing = repo.getMemberByEmail(email);
    if (existing !== null) {
      if (existing.revokedAt === null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "A member with this email already exists.",
        );
      }
      if (!actor.isAdmin) {
        throw new DomainError("UNAUTHORIZED_ROLE", "Only an Admin can restore a revoked member.");
      }
      const restored: InstanceMember = {
        ...existing,
        canCreateJars: requestedCanCreateJars,
        invitedBy: actor.id,
        revokedAt: null,
      };
      repo.saveMember(restored);
      return { member: restored };
    }

    const member: InstanceMember = {
      id: validateMemberId(command.newMemberId),
      email,
      isAdmin: false,
      canCreateJars: requestedCanCreateJars,
      invitedBy: actor.id,
      createdAt: nowMs,
      revokedAt: null,
    };
    repo.saveMember(member);
    return { member };
  });
}

export function updateInstanceMember(
  uow: MultiJarUnitOfWork,
  command: UpdateMemberCommand,
): MemberMutationDto {
  return uow.runMultiJar((repo) => {
    const actor = requireActiveActor(repo, command.actorMemberId);
    assertMemberIsAdmin(actor);

    const targetId = validateMemberId(command.targetMemberId);
    const target = repo.getMemberById(targetId);
    if (target === null) {
      throw new DomainError("NOT_FOUND", "Member not found.");
    }
    if (target.revokedAt !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Cannot update a revoked member.");
    }

    const updated: InstanceMember = {
      ...target,
      canCreateJars: command.canCreateJars,
    };
    repo.saveMember(updated);
    return { member: updated };
  });
}

export function revokeInstanceMember(
  uow: MultiJarUnitOfWork,
  command: RevokeMemberCommand,
  nowMs: number,
): MemberMutationDto {
  return uow.runMultiJar((repo) => {
    const actor = requireActiveActor(repo, command.actorMemberId);
    assertMemberIsAdmin(actor);

    const targetId = validateMemberId(command.targetMemberId);
    const target = repo.getMemberById(targetId);
    if (target === null) {
      throw new DomainError("NOT_FOUND", "Member not found.");
    }
    if (target.revokedAt !== null) {
      return { member: target };
    }
    if (target.isAdmin && repo.countActiveAdmins() <= 1) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Cannot revoke the last active Admin.");
    }

    const revoked: InstanceMember = {
      ...target,
      revokedAt: nowMs,
    };
    repo.saveMember(revoked);
    return { member: revoked };
  });
}
