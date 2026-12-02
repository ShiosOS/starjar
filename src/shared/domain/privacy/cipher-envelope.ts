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

export function formatAad(context: AadContext): string {
  const id = context.id.trim();
  const field = context.field.trim();
  if (id.length === 0 || field.length === 0) {
    throw new DomainError("INVALID_INPUT", "AAD id and field must be non-empty.");
  }
  if (context.jarId !== undefined) {
    const jarId = context.jarId.trim();
    if (jarId.length === 0) {
      throw new DomainError("INVALID_INPUT", "AAD jarId must be non-empty when provided.");
    }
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
