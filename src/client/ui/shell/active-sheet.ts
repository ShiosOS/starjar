import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import type { SavedCustomTheme } from "../../../shared/domain/device/device-preferences";
import type {
  DecryptedHouseRuleItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
} from "../../application/ports";

export type ActiveSheetInput =
  | { readonly kind: "jar_switcher" }
  | { readonly kind: "create_jar"; readonly created: boolean }
  | { readonly kind: "jar_members" }
  | { readonly kind: "admin_members" }
  | { readonly kind: "adjust"; readonly initialKind: PointAdjustmentKind }
  | { readonly kind: "role_swap" }
  | { readonly kind: "diagnostics" }
  | { readonly kind: "quest_form"; readonly editing: DecryptedQuestItem | null }
  | {
      readonly kind: "quest_action";
      readonly mode: "complete" | "approve" | "reject";
      readonly item: DecryptedQuestItem;
    }
  | { readonly kind: "rule_form"; readonly editing: DecryptedHouseRuleItem | null }
  | { readonly kind: "rule_slip"; readonly item: DecryptedHouseRuleItem }
  | { readonly kind: "reward_form"; readonly editing: DecryptedRewardItem | null }
  | {
      readonly kind: "redemption_resolve";
      readonly mode: "fulfill" | "refund";
      readonly item: DecryptedRedemptionItem;
    }
  | {
      readonly kind: "theme_editor";
      readonly editing: SavedCustomTheme | null;
      readonly remixing: SavedCustomTheme | null;
    };

export type ActiveSheet = ActiveSheetInput & { readonly key: number };
