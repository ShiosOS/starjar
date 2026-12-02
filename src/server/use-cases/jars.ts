import * as v from "valibot";
import { swapRolesResponseSchema, type JarSyncStateDto } from "../../shared/contracts/wire-schemas";
import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import type {
  HouseholdSnapshot,
  RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import { otherMemberSlot, type MemberSlot } from "../../shared/domain/household/member-slot";
import {
  PRIMARY_JAR_ID,
  actorSlotForJarRole,
  assertCanSwapJarRoles,
  assertJarActive,
  assertJarEarner,
  assertJarOrganizer,
  assertJarOwner,
  assertMemberCanInvite,
  createJarSnapshot,
  normalizeMemberEmail,
  validateJarId,
  validateMemberId,
  type InstanceMember,
  type JarMember,
  type JarRole,
  type JarSnapshot,
  type JarSummary,
  type MemberId,
} from "../../shared/domain/jars/jar";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import { getSyncState, swapRoles, type GetSyncStateOptions } from "./household";
import { requireActiveMember } from "./members";
import type {
  HouseholdUnitOfWork,
  MultiJarRepository,
  MultiJarUnitOfWork,
} from "./household-repository";

export interface JarListDto {
  readonly jars: readonly JarSummary[];
}

export interface CreateJarCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
  readonly earnerMemberId?: MemberId;
  readonly earnerEmail?: string;
  readonly newEarnerMemberId: MemberId;
  readonly coOrganizerIds?: readonly MemberId[];
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
}

export interface ArchiveJarCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
  readonly archived: boolean;
}

export interface JarMutationDto {
  readonly jar: JarSnapshot;
}

export interface DeleteJarCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
}

export interface DeleteJarDto {
  readonly deleted: boolean;
  readonly jarId: string;
}

export interface AddJarMemberCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
  readonly memberId?: MemberId;
  readonly email?: string;
  readonly newMemberId: MemberId;
}

export interface AddJarMemberDto {
  readonly member: JarMember;
  readonly members: readonly JarMember[];
  readonly version: number;
}

export interface RemoveJarMemberCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
  readonly targetMemberId: MemberId;
}

export interface RemoveJarMemberDto {
  readonly removed: boolean;
  readonly members: readonly JarMember[];
  readonly version: number;
}

export interface SwapJarRolesCommand {
  readonly actorMemberId: MemberId;
  readonly jarId: string;
  readonly balanceMode: RoleSwapBalanceMode;
  readonly resetEntryId: string;
  readonly swapEntryId: string;
  readonly idempotencyKey: string;
}

export interface SwapJarRolesResult {
  readonly household: HouseholdSnapshot;
  readonly jar: JarSnapshot;
  readonly entries: readonly ActivityEntry[];
  readonly replayed: boolean;
}

export interface JarAccessPolicy {
  readonly requireActive?: boolean;
  readonly requireRole?: "owner" | "organizer" | "earner";
}

export interface JarExecutionContext {
  readonly jar: JarSnapshot;
  readonly role: JarRole;
  readonly members: readonly JarMember[];
  readonly actorSlot: MemberSlot;
  readonly jarUow: HouseholdUnitOfWork;
  readonly repo: MultiJarRepository;
}

function resolveOrInviteMember(
  repo: MultiJarRepository,
  actor: InstanceMember,
  options: {
    readonly memberId?: MemberId | undefined;
    readonly email?: string | undefined;
    readonly newMemberId: MemberId;
    readonly nowMs: number;
  },
): InstanceMember {
  if (options.memberId !== undefined) {
    const id = validateMemberId(options.memberId);
    const existing = repo.getMemberById(id);
    if (existing === null) {
      throw new DomainError("NOT_FOUND", "Target member not found.");
    }
    if (existing.revokedAt !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Cannot add a revoked member to a Jar.");
    }
    return existing;
  }

  if (options.email !== undefined) {
    const normalizedEmail = normalizeMemberEmail(options.email);
    const existing = repo.getMemberByEmail(normalizedEmail);
    if (existing !== null) {
      if (existing.revokedAt !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          actor.isAdmin
            ? "This member's access is revoked. Restore them in Household People before adding them to a Jar."
            : "Cannot add a revoked member to a Jar.",
        );
      }
      return existing;
    }
    assertMemberCanInvite(actor);
    const created: InstanceMember = {
      id: validateMemberId(options.newMemberId),
      email: normalizedEmail,
      isAdmin: false,
      canCreateJars: false,
      invitedBy: actor.id,
      createdAt: options.nowMs,
      revokedAt: null,
    };
    repo.saveMember(created);
    return created;
  }

  throw new DomainError("INVALID_INPUT", "Either memberId or email must be provided.");
}

export function withJarAccess<T>(
  uow: MultiJarUnitOfWork,
  jarId: string,
  actorMemberId: MemberId,
  policy: JarAccessPolicy,
  execute: (context: JarExecutionContext) => T,
): T {
  const normalizedJarId = validateJarId(jarId);
  return uow.runMultiJar((repo) => {
    const actorRecord = repo.getMemberById(actorMemberId);
    if (actorRecord !== null && actorRecord.revokedAt !== null) {
      throw new DomainError("NOT_FOUND", "Not Found");
    }
    const jar = repo.getJar(normalizedJarId);
    if (jar === null) {
      if (
        normalizedJarId === PRIMARY_JAR_ID &&
        repo.listJarsForMember(actorMemberId).length === 0
      ) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
      }
      throw new DomainError("NOT_FOUND", "Not Found");
    }
    const membership = repo.getJarMember(normalizedJarId, actorMemberId);
    if (membership === null) {
      throw new DomainError("NOT_FOUND", "Not Found");
    }
    if (policy.requireActive === true) {
      assertJarActive(jar);
    }
    if (policy.requireRole === "owner") {
      assertJarOwner(membership.role);
    } else if (policy.requireRole === "organizer") {
      assertJarOrganizer(membership.role);
    } else if (policy.requireRole === "earner") {
      assertJarEarner(membership.role);
    }
    const members = repo.listJarMembers(normalizedJarId);
    const actorSlot = actorSlotForJarRole(jar, membership.role);
    const jarUow = uow.forJar(normalizedJarId, actorMemberId);
    return execute({
      jar,
      role: membership.role,
      members,
      actorSlot,
      jarUow,
      repo,
    });
  });
}

export function listMemberJars(uow: MultiJarUnitOfWork, actorMemberId: MemberId): JarListDto {
  return uow.runMultiJar((repo) => {
    requireActiveMember(repo, actorMemberId);
    return {
      jars: repo.listJarsForMember(actorMemberId),
    };
  });
}

export function createJar(
  uow: MultiJarUnitOfWork,
  command: CreateJarCommand,
  nowMs: number,
): JarSummary {
  return uow.runMultiJar((repo) => {
    const actor = requireActiveMember(repo, command.actorMemberId);
    assertMemberCanInvite(actor);

    const jarId = validateJarId(command.jarId);
    if (repo.getJar(jarId) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A Jar with this ID already exists.");
    }

    const earner = resolveOrInviteMember(repo, actor, {
      memberId: command.earnerMemberId,
      email: command.earnerEmail,
      newMemberId: command.newEarnerMemberId,
      nowMs,
    });

    const jar = createJarSnapshot({
      id: jarId,
      ownerMemberId: actor.id,
      earnerMemberId: earner.id,
      keyFingerprint: command.keyFingerprint,
      encryptedProfile: command.encryptedProfile,
      timezone: command.timezone,
      nowMs,
    });

    const coOrganizerIds = new Set<MemberId>();
    for (const rawId of command.coOrganizerIds ?? []) {
      const memberId = validateMemberId(rawId);
      if (memberId === actor.id || memberId === earner.id) {
        throw new DomainError(
          "INVALID_INPUT",
          "Co-Organizers must be distinct from the Jar owner and earner.",
        );
      }
      const member = repo.getMemberById(memberId);
      if (member === null) {
        throw new DomainError("NOT_FOUND", "Co-Organizer member not found.");
      }
      if (member.revokedAt !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Cannot add a revoked member as Co-Organizer.",
        );
      }
      coOrganizerIds.add(member.id);
    }

    repo.saveJar(jar);
    const members: JarMember[] = [
      { jarId: jar.id, memberId: actor.id, role: "owner", createdAt: nowMs },
      { jarId: jar.id, memberId: earner.id, role: "earner", createdAt: nowMs },
    ];
    for (const coOrgId of coOrganizerIds) {
      members.push({ jarId: jar.id, memberId: coOrgId, role: "organizer", createdAt: nowMs });
    }
    for (const member of members) {
      repo.saveJarMember(member);
    }

    return {
      jar,
      role: "owner",
      members: repo.listJarMembers(jar.id),
      pendingApprovalsCount: 0,
    };
  });
}

export function setJarArchived(
  uow: MultiJarUnitOfWork,
  command: ArchiveJarCommand,
  nowMs: number,
): JarMutationDto {
  return withJarAccess(
    uow,
    command.jarId,
    command.actorMemberId,
    { requireRole: "owner" },
    ({ jar, repo }) => {
      const nextStatus = command.archived ? "archived" : "active";
      if (jar.status === nextStatus) {
        return { jar };
      }
      const updated: JarSnapshot = {
        ...jar,
        status: nextStatus,
        version: jar.version + 1,
        updatedAt: nowMs,
      };
      repo.saveJar(updated);
      return { jar: updated };
    },
  );
}

export function deleteJar(uow: MultiJarUnitOfWork, command: DeleteJarCommand): DeleteJarDto {
  return withJarAccess(
    uow,
    command.jarId,
    command.actorMemberId,
    { requireRole: "owner" },
    ({ jar, repo }) => {
      repo.deleteJar(jar.id);
      return { deleted: true, jarId: jar.id };
    },
  );
}

export function addJarMember(
  uow: MultiJarUnitOfWork,
  command: AddJarMemberCommand,
  nowMs: number,
): AddJarMemberDto {
  return withJarAccess(
    uow,
    command.jarId,
    command.actorMemberId,
    { requireActive: true, requireRole: "owner" },
    ({ jar, repo }) => {
      const actor = requireActiveMember(repo, command.actorMemberId);
      const target = resolveOrInviteMember(repo, actor, {
        memberId: command.memberId,
        email: command.email,
        newMemberId: command.newMemberId,
        nowMs,
      });

      if (repo.getJarMember(jar.id, target.id) !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "This member already belongs to this Jar.",
        );
      }

      const added: JarMember = {
        jarId: jar.id,
        memberId: target.id,
        role: "organizer",
        createdAt: nowMs,
      };
      repo.saveJarMember(added);
      const nextVersion = jar.version + 1;
      repo.saveJar({
        ...jar,
        version: nextVersion,
        updatedAt: nowMs,
      });

      return {
        member: added,
        members: repo.listJarMembers(jar.id),
        version: nextVersion,
      };
    },
  );
}

export function removeJarMember(
  uow: MultiJarUnitOfWork,
  command: RemoveJarMemberCommand,
  nowMs: number,
): RemoveJarMemberDto {
  return withJarAccess(
    uow,
    command.jarId,
    command.actorMemberId,
    { requireActive: true, requireRole: "owner" },
    ({ jar, repo }) => {
      const targetId = validateMemberId(command.targetMemberId);
      const existing = repo.getJarMember(jar.id, targetId);
      if (existing === null) {
        throw new DomainError("NOT_FOUND", "Member is not part of this Jar.");
      }
      if (existing.role !== "organizer") {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Only Co-Organizers can be removed from a Jar.",
        );
      }

      repo.deleteJarMember(jar.id, targetId);
      const nextVersion = jar.version + 1;
      repo.saveJar({
        ...jar,
        version: nextVersion,
        updatedAt: nowMs,
      });

      return {
        removed: true,
        members: repo.listJarMembers(jar.id),
        version: nextVersion,
      };
    },
  );
}

export function getJarSyncState(
  uow: MultiJarUnitOfWork,
  jarId: string,
  actorMemberId: MemberId,
  nowMs: number,
  options: GetSyncStateOptions = {},
): JarSyncStateDto {
  return withJarAccess(uow, jarId, actorMemberId, {}, ({ jar, role, members, jarUow }) => {
    const syncState = getSyncState(jarUow, nowMs, options);
    if (!syncState.initialized) {
      throw new DomainError("NOT_FOUND", "Not Found");
    }
    return {
      initialized: true,
      jar,
      role,
      members: [...members],
      household: syncState.household,
      quests: syncState.quests,
      rules: syncState.rules,
      makeups: syncState.makeups,
      rewards: syncState.rewards,
      redemptions: syncState.redemptions,
      themes: syncState.themes,
      activity: syncState.activity,
    };
  });
}

export function swapJarRoles(
  uow: MultiJarUnitOfWork,
  command: SwapJarRolesCommand,
  nowMs: number,
): SwapJarRolesResult {
  return withJarAccess(
    uow,
    command.jarId,
    command.actorMemberId,
    { requireActive: true },
    ({ jar, role, members, actorSlot, jarUow, repo }) => {
      // Check idempotent replay first: after a swap succeeds, the caller's role has already
      // flipped from owner -> earner, so retrying with the same Idempotency-Key must replay
      // the cached response instead of failing with UNAUTHORIZED_ROLE.
      const replayed = jarUow.run((jarRepo) => {
        const prevActorSlot = otherMemberSlot(actorSlot);
        const cached =
          jarRepo.getIdempotentResult(command.idempotencyKey, actorSlot) ??
          jarRepo.getIdempotentResult(command.idempotencyKey, prevActorSlot);
        if (cached === null) {
          return null;
        }
        return v.parse(swapRolesResponseSchema, JSON.parse(cached.responseJson));
      });
      if (replayed !== null) {
        return {
          household: replayed.household,
          jar,
          entries: replayed.entries,
          replayed: true,
        };
      }

      assertJarOrganizer(role);
      assertCanSwapJarRoles(members);
      for (const member of members) {
        const record = repo.getMemberById(member.memberId);
        if (record !== null && record.revokedAt !== null) {
          throw new DomainError(
            "INVALID_STATE_TRANSITION",
            "Cannot swap roles with a revoked member.",
          );
        }
      }

      const result = swapRoles(
        jarUow,
        {
          actor: actorSlot,
          balanceMode: command.balanceMode,
          resetEntryId: command.resetEntryId,
          swapEntryId: command.swapEntryId,
          idempotencyKey: command.idempotencyKey,
        },
        nowMs,
      );
      if (!result.replayed) {
        repo.swapJarOwnerAndEarner(jar.id, nowMs);
      }
      const updatedJar = repo.getJar(jar.id);
      if (updatedJar === null) {
        throw new Error("Jar disappeared during role swap.");
      }
      return {
        household: result.household,
        jar: updatedJar,
        entries: result.entries,
        replayed: result.replayed,
      };
    },
  );
}
