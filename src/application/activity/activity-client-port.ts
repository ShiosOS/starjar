import type { ActivityEntry, PointAdjustmentKind } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import type { ActivityPageDto } from "./use-cases";

export interface AdjustPointsRequest {
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface AdjustPointsResponseDto {
  readonly household: HouseholdSnapshot;
  readonly entry: ActivityEntry;
}

export interface ActivityClientPort {
  adjustPoints(request: AdjustPointsRequest): Promise<AdjustPointsResponseDto>;
  listActivity(limit?: number, beforeSeq?: number): Promise<ActivityPageDto>;
}
