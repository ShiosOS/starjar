import { earnerDisplayName } from "../../../shared/domain/household/household";
import { assignerSlotForJar } from "../../../shared/domain/jars/jar";
import type { DecryptedJarSummaryItem } from "../../application/ports";

export function jarDisplayTitle(item: DecryptedJarSummaryItem): string {
  if (item.profile === null) {
    return item.fallbackTitle;
  }
  return earnerDisplayName(item.profile, assignerSlotForJar(item.jar));
}

export function jarDisplayLabel(item: DecryptedJarSummaryItem): string {
  if (item.profile === null) {
    return item.fallbackTitle;
  }
  return `${item.profile.currencyEmoji} ${jarDisplayTitle(item)}`;
}
