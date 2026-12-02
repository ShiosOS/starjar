<script setup lang="ts">
import { Minus, Pencil, Plus, ScrollText, Trash2 } from "@lucide/vue";
import { computed } from "vue";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import type { DecryptedHouseRuleItem } from "../../application/ports";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";

const props = defineProps<{
  currentSlot: MemberSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  items: readonly DecryptedHouseRuleItem[];
  loading: boolean;
  busy: boolean;
  offline: boolean;
}>();

const emit = defineEmits<{
  openCreate: [];
  openEdit: [item: DecryptedHouseRuleItem];
  delete: [ruleId: string];
  bonus: [item: DecryptedHouseRuleItem];
  openSlip: [item: DecryptedHouseRuleItem];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <ScrollText class="h-4 w-4 text-accent" />
        <h2 class="text-sm font-semibold text-ink">House Rules</h2>
        <span
          class="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink-subtle tabular-nums"
        >
          {{ items.length }}
        </span>
      </div>
      <AppButton
        v-if="isAssigner"
        variant="primary"
        size="sm"
        :disabled="busy || offline"
        @click="emit('openCreate')"
      >
        <Plus class="mr-1 h-3.5 w-3.5" />
        New Rule
      </AppButton>
    </div>

    <p v-if="items.length === 0 && !loading" class="py-5 text-center text-xs text-ink-subtle">
      <template v-if="isAssigner">
        No house rules yet. Tap <strong>New Rule</strong> to add shared household expectations.
      </template>
      <template v-else> No house rules listed yet. </template>
    </p>

    <ul v-else class="space-y-3">
      <li
        v-for="item in items"
        :key="item.rule.id"
        data-testid="house-rule-item"
        class="space-y-3 rounded-2xl border border-border bg-surface p-3.5"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
            <p
              v-if="item.payload.detail.length > 0"
              class="text-xs leading-relaxed break-words text-ink-muted"
            >
              {{ item.payload.detail }}
            </p>
          </div>

          <div
            v-if="
              item.rule.defaultBonusPoints !== null || item.rule.defaultDeductionPoints !== null
            "
            class="flex shrink-0 flex-wrap items-center justify-end gap-1"
          >
            <span
              v-if="item.rule.defaultBonusPoints !== null"
              class="rounded-full bg-positive/15 px-2 py-0.5 text-xs font-bold text-positive tabular-nums"
            >
              +{{ item.rule.defaultBonusPoints }} {{ profile.currencyEmoji }}
            </span>
            <span
              v-if="item.rule.defaultDeductionPoints !== null"
              class="rounded-full bg-danger/15 px-2 py-0.5 text-xs font-bold text-danger tabular-nums"
            >
              -{{ item.rule.defaultDeductionPoints }} {{ profile.currencyEmoji }}
            </span>
          </div>
        </div>

        <div
          v-if="isAssigner"
          class="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5"
        >
          <div class="flex items-center gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="rule-bonus-button"
              :aria-label="`Bonus for ${item.payload.title}`"
              :disabled="busy"
              @click="emit('bonus', item)"
            >
              <Plus class="mr-1 h-3.5 w-3.5 text-positive" />
              Bonus +{{ item.rule.defaultBonusPoints ?? 5 }}
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="rule-slip-button"
              :aria-label="`Slip for ${item.payload.title}`"
              :disabled="busy"
              @click="emit('openSlip', item)"
            >
              <Minus class="mr-1 h-3.5 w-3.5 text-danger" />
              Slip -{{ item.rule.defaultDeductionPoints ?? 5 }}
            </AppButton>
          </div>

          <div class="flex items-center gap-1">
            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`Edit ${item.payload.title}`"
              :disabled="busy || offline"
              @click="emit('openEdit', item)"
            >
              <Pencil class="h-3.5 w-3.5" />
            </AppButton>
            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`Remove ${item.payload.title}`"
              :disabled="busy || offline"
              @click="emit('delete', item.rule.id)"
            >
              <Trash2 class="h-3.5 w-3.5 text-danger" />
            </AppButton>
          </div>
        </div>
      </li>
    </ul>
  </AppCard>
</template>
