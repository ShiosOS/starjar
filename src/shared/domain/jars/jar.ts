import { otherMemberSlot, type MemberSlot } from "../household/member-slot";
import { assertValidKeyFingerprint, type CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

export const PRIMARY_JAR_ID = "jar-primary";

export type MemberId = string;

export const JAR_ROLES = ["owner", "organizer", "earner"] as const;
export type JarRole = (typeof JAR_ROLES)[number];

export const JAR_STATUSES = ["active", "archived"] as const;
export type JarStatus = (typeof JAR_STATUSES)[number];

export interface InstanceMember {
  readonly id: MemberId;
  readonly email: string;
  readonly isAdmin: boolean;
  readonly canCreateJars: boolean;
  readonly invitedBy: MemberId | null;
  readonly createdAt: number;
  readonly revokedAt: number | null;
}

export interface JarMember {
  readonly jarId: string;
  readonly memberId: MemberId;
  readonly role: JarRole;
  readonly createdAt: number;
}

export interface JarSnapshot {
  readonly id: string;
  readonly ownerMemberId: MemberId;
  readonly earnerMemberId: MemberId;
  readonly assignerSlot?: MemberSlot;
  readonly balance: number;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly status: JarStatus;
  readonly pausedAt: number | null;
  readonly pinnedRewardId: string | null;
  readonly version: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface JarSummary {
  readonly jar: JarSnapshot;
  readonly role: JarRole;
  readonly members: readonly JarMember[];
  readonly pendingApprovalsCount: number;
}

const MAX_ID_LENGTH = 64;
const MAX_EMAIL_LENGTH = 254;
const MAX_EMAIL_LOCAL_LENGTH = 64;
const MAX_TIMEZONE_LENGTH = 64;
const FORBIDDEN_ID_CHARS_PATTERN = /[:/?#%\s]/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function parseJarRole(raw: string): JarRole | null {
  for (const candidate of JAR_ROLES) {
    if (candidate === raw) {
      return candidate;
    }
  }
  return null;
}

export function parseJarStatus(raw: string): JarStatus | null {
  for (const candidate of JAR_STATUSES) {
    if (candidate === raw) {
      return candidate;
    }
  }
  return null;
}

export function parseMemberEmail(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > MAX_EMAIL_LENGTH ||
    /\s/.test(normalized) ||
    hasControlChar(normalized)
  ) {
    return null;
  }
  const atIndex = normalized.indexOf("@");
  if (atIndex <= 0 || atIndex > MAX_EMAIL_LOCAL_LENGTH || atIndex !== normalized.lastIndexOf("@")) {
    return null;
  }
  const domain = normalized.slice(atIndex + 1);
  if (
    domain.length < 3 ||
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".")
  ) {
    return null;
  }
  const labels = domain.split(".");
  if (labels.some((label) => !DOMAIN_LABEL_PATTERN.test(label))) {
    return null;
  }
  return normalized;
}

export function normalizeMemberEmail(raw: string): string {
  const parsed = parseMemberEmail(raw);
  if (parsed === null) {
    throw new DomainError("INVALID_INPUT", "Please enter a valid email address.");
  }
  return parsed;
}

export function validateJarId(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_ID_LENGTH ||
    trimmed.includes("..") ||
    FORBIDDEN_ID_CHARS_PATTERN.test(trimmed) ||
    hasControlChar(trimmed)
  ) {
    throw new DomainError("INVALID_INPUT", "Jar ID must be between 1 and 64 safe characters.");
  }
  return trimmed;
}

export function validateMemberId(raw: string): MemberId {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_ID_LENGTH ||
    trimmed.includes("..") ||
    FORBIDDEN_ID_CHARS_PATTERN.test(trimmed) ||
    hasControlChar(trimmed)
  ) {
    throw new DomainError("INVALID_INPUT", "Member ID must be between 1 and 64 safe characters.");
  }
  return trimmed;
}

export function validateJarTimezone(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TIMEZONE_LENGTH) {
    throw new DomainError("INVALID_INPUT", "Timezone must be a non-empty IANA timezone name.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
  } catch (_error) {
    throw new DomainError("INVALID_INPUT", "Timezone must be a valid IANA timezone name.");
  }
  return trimmed;
}

export function canMemberInvite(member: InstanceMember): boolean {
  return member.revokedAt === null && (member.isAdmin || member.canCreateJars);
}

export function assertMemberCanInvite(member: InstanceMember): void {
  if (!canMemberInvite(member)) {
    throw new DomainError(
      "UNAUTHORIZED_ROLE",
      "Only Admins or Jar Creators can perform this action.",
    );
  }
}

export function assertMemberIsAdmin(member: InstanceMember): void {
  if (member.revokedAt !== null || !member.isAdmin) {
    throw new DomainError("UNAUTHORIZED_ROLE", "Only an Admin can perform this action.");
  }
}

export function isJarOrganizerRole(role: JarRole): boolean {
  return role === "owner" || role === "organizer";
}

export function assertJarActive(jar: JarSnapshot): void {
  if (jar.status === "archived") {
    throw new DomainError("INVALID_STATE_TRANSITION", "Archived jars are read-only.");
  }
}

export function assertJarOrganizer(role: JarRole): void {
  if (!isJarOrganizerRole(role)) {
    throw new DomainError("UNAUTHORIZED_ROLE", "Only a Jar Organizer can perform this action.");
  }
}

export function assertJarOwner(role: JarRole): void {
  if (role !== "owner") {
    throw new DomainError("UNAUTHORIZED_ROLE", "Only the Jar Owner can perform this action.");
  }
}

export function assertJarEarner(role: JarRole): void {
  if (role !== "earner") {
    throw new DomainError("UNAUTHORIZED_ROLE", "Only the Jar Earner can perform this action.");
  }
}

export function canSwapJarRoles(members: readonly JarMember[]): boolean {
  if (members.length !== 2) {
    return false;
  }
  let owners = 0;
  let earners = 0;
  for (const member of members) {
    if (member.role === "owner") {
      owners += 1;
    } else if (member.role === "earner") {
      earners += 1;
    } else {
      return false;
    }
  }
  return owners === 1 && earners === 1;
}

export function assertCanSwapJarRoles(members: readonly JarMember[]): void {
  if (!canSwapJarRoles(members)) {
    throw new DomainError(
      "INVALID_STATE_TRANSITION",
      "Role swap is only available on 1-on-1 Jars.",
    );
  }
}

export function assignerSlotForJar(
  jar: Pick<JarSnapshot, "ownerMemberId"> & { readonly assignerSlot?: MemberSlot | undefined },
): MemberSlot {
  if (jar.assignerSlot !== undefined) {
    return jar.assignerSlot;
  }
  return jar.ownerMemberId === "member_b" ? "member_b" : "member_a";
}

export function actorSlotForJarRole(
  jar: Pick<JarSnapshot, "ownerMemberId"> & { readonly assignerSlot?: MemberSlot | undefined },
  role: JarRole,
): MemberSlot {
  const assignerSlot = assignerSlotForJar(jar);
  return isJarOrganizerRole(role) ? assignerSlot : otherMemberSlot(assignerSlot);
}

export interface CreateJarInput {
  readonly id: string;
  readonly ownerMemberId: MemberId;
  readonly earnerMemberId: MemberId;
  readonly assignerSlot?: MemberSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly nowMs: number;
}

export function createJarSnapshot(input: CreateJarInput): JarSnapshot {
  const id = validateJarId(input.id);
  const ownerMemberId = validateMemberId(input.ownerMemberId);
  const earnerMemberId = validateMemberId(input.earnerMemberId);
  if (ownerMemberId === earnerMemberId) {
    throw new DomainError("INVALID_INPUT", "Jar owner and earner must be different members.");
  }
  const keyFingerprint = assertValidKeyFingerprint(input.keyFingerprint);
  const timezone = validateJarTimezone(input.timezone);
  const assignerSlot =
    input.assignerSlot ?? (ownerMemberId === "member_b" ? "member_b" : "member_a");

  return {
    id,
    ownerMemberId,
    earnerMemberId,
    assignerSlot,
    balance: 0,
    keyFingerprint,
    encryptedProfile: input.encryptedProfile,
    timezone,
    status: "active",
    pausedAt: null,
    pinnedRewardId: null,
    version: 1,
    createdAt: input.nowMs,
    updatedAt: input.nowMs,
  };
}
