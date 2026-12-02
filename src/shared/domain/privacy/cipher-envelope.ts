import { DomainError } from "../shared/errors";

export interface CipherEnvelope {
  readonly v: 1;
  readonly iv: string;
  readonly ct: string;
}

type AadEntity =
  | "household"
  | "quest"
  | "reward"
  | "redemption"
  | "activity"
  | "push"
  | "rule"
  | "makeup"
  | "theme";

export interface AadContext {
  readonly entity: AadEntity;
  readonly id: string;
  readonly field: string;
  readonly jarId?: string;
}

const KEY_FINGERPRINT_PATTERN = /^[0-9a-f]{32}$/;
const PRIMARY_JAR_AAD_ID = "jar-primary";
const FORBIDDEN_AAD_COMPONENT_PATTERN = /[:\s]/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function validateAadSegment(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    FORBIDDEN_AAD_COMPONENT_PATTERN.test(trimmed) ||
    hasControlChar(raw)
  ) {
    throw new DomainError(
      "INVALID_INPUT",
      `AAD ${label} must be non-empty and cannot contain colons or whitespace.`,
    );
  }
  return trimmed;
}

export function formatAad(context: AadContext): string {
  const id = validateAadSegment(context.id, "id");
  const field = validateAadSegment(context.field, "field");
  if (context.jarId !== undefined) {
    const jarId = validateAadSegment(context.jarId, "jarId");
    if (jarId !== PRIMARY_JAR_AAD_ID) {
      return `starjar:v1:jar:${jarId}:${context.entity}:${id}:${field}`;
    }
  }
  return `starjar:v1:${context.entity}:${id}:${field}`;
}

export function assertValidKeyFingerprint(fingerprint: string): string {
  if (!KEY_FINGERPRINT_PATTERN.test(fingerprint)) {
    throw new DomainError(
      "INVALID_INPUT",
      "Key fingerprint must be a 32-character lowercase hex string.",
    );
  }
  return fingerprint;
}
