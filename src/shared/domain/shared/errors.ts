export type DomainErrorCode =
  | "INVALID_MEMBER_EMAILS"
  | "UNAUTHORIZED_ROLE"
  | "NOT_FOUND"
  | "INSUFFICIENT_POINTS"
  | "OUT_OF_STOCK"
  | "COOLDOWN_ACTIVE"
  | "INVALID_STATE_TRANSITION"
  | "INVALID_INPUT";

export class DomainError extends Error {
  public readonly code: DomainErrorCode;

  public constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}
