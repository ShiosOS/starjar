import type { ActivityEntry } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import type { RedemptionSnapshot } from "../../domain/rewards/redemption";
import type { RewardSnapshot } from "../../domain/rewards/reward";
import type { RewardMutationDto, ShopDto } from "./use-cases";

export interface CreateRewardRequest {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
}

export interface UpdateRewardRequest {
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
}

export interface RedeemRewardRequest {
  readonly redemptionId: string;
  readonly entryId: string;
  readonly encryptedSnapshot: CipherEnvelope;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface FulfillRedemptionRequest {
  readonly encryptedResolvedNote: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RefundRedemptionRequest {
  readonly entryId: string;
  readonly encryptedResolvedNote: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RedemptionActionResponseDto {
  readonly household: HouseholdSnapshot;
  readonly reward: RewardSnapshot | null;
  readonly redemption: RedemptionSnapshot;
  readonly entry: ActivityEntry | null;
}

export interface RewardClientPort {
  listShop(includeInactive?: boolean): Promise<ShopDto>;
  createReward(request: CreateRewardRequest): Promise<RewardMutationDto>;
  updateReward(rewardId: string, request: UpdateRewardRequest): Promise<RewardMutationDto>;
  redeemReward(
    rewardId: string,
    request: RedeemRewardRequest,
  ): Promise<RedemptionActionResponseDto>;
  fulfillRedemption(
    redemptionId: string,
    request: FulfillRedemptionRequest,
  ): Promise<RedemptionActionResponseDto>;
  refundRedemption(
    redemptionId: string,
    request: RefundRedemptionRequest,
  ): Promise<RedemptionActionResponseDto>;
}
