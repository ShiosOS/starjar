<script setup lang="ts">
import { ArrowLeft, Minus, Pencil, Plus, Trash2 } from "@lucide/vue";
import { computed, ref } from "vue";
import type {
  HouseholdProfile,
  HouseholdSnapshot,
} from "../../../shared/domain/household/household";
import type { MemberSlot } from "../../../shared/domain/household/member-slot";
import type { DecryptedHouseRuleItem } from "../../application/ports";
import AppButton from "../components/ui/AppButton.vue";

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
  back: [];
  openCreate: [];
  openEdit: [item: DecryptedHouseRuleItem];
  delete: [ruleId: string];
  bonus: [item: DecryptedHouseRuleItem];
  openSlip: [item: DecryptedHouseRuleItem];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
const confirmingDeleteId = ref<string | null>(null);

function confirmDelete(ruleId: string): void {
  confirmingDeleteId.value = null;
  emit("delete", ruleId);
}
</script>

<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <AppButton variant="ghost" size="sm" @click="emit('back')">
          <ArrowLeft class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Settings
        </AppButton>
        <h2 class="hidden text-[22px] font-bold tracking-tight text-ink lg:block">House rules</h2>
      </div>
      <AppButton
        v-if="isAssigner"
        variant="primary"
        size="sm"
        :disabled="busy || offline"
        @click="emit('openCreate')"
      >
        <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        New rule
      </AppButton>
    </div>

    <p class="text-sm leading-relaxed text-ink-muted">
      Defaults appear as quick options when giving or taking
      {{ profile.currencyName.toLowerCase() }}.
    </p>

    <div v-if="loading && items.length === 0" class="space-y-3 py-2" aria-busy="true">
      <div v-for="n in 3" :key="n" class="h-14 animate-pulse rounded-2xl bg-surface-muted" />
    </div>

    <div
      v-else-if="items.length === 0"
      class="rounded-[18px] border border-border bg-surface-card px-5 py-8 text-center"
    >
      <p class="text-base font-bold text-ink">No rules yet</p>
      <p class="mt-1 text-xs text-ink-muted">
        <template v-if="isAssigner"> Select <strong>New rule</strong> to add one. </template>
        <template v-else>Shared rules will appear here once added.</template>
      </p>
    </div>

    <TransitionGroup
      v-else
      tag="ul"
      name="sj-ledger"
      class="divide-y divide-border overflow-hidden rounded-[18px] border border-border bg-surface-card"
    >
      <li
        v-for="item in items"
        :key="item.rule.id"
        data-testid="house-rule-item"
        class="space-y-2.5 p-4"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <p class="text-[15.5px] font-semibold break-words text-ink">
              {{ item.payload.title }}
            </p>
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
            class="flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-xs font-bold tabular-nums"
          >
            <span
              v-if="item.rule.defaultBonusPoints !== null"
              class="rounded-xl bg-positive-soft px-2.5 py-0.5 text-positive"
            >
              +{{ item.rule.defaultBonusPoints }} {{ profile.currencyEmoji }}
            </span>
            <span
              v-if="item.rule.defaultDeductionPoints !== null"
              class="rounded-xl bg-danger-soft px-2.5 py-0.5 text-danger"
            >
              -{{ item.rule.defaultDeductionPoints }} {{ profile.currencyEmoji }}
            </span>
          </div>
        </div>

        <div v-if="isAssigner" class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div class="flex flex-wrap items-center gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="rule-bonus-button"
              :aria-label="`Bonus for ${item.payload.title}`"
              :disabled="busy"
              @click="emit('bonus', item)"
            >
              <Plus class="mr-1 h-3.5 w-3.5 text-positive" aria-hidden="true" />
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
              <Minus class="mr-1 h-3.5 w-3.5 text-danger" aria-hidden="true" />
              Slip -{{ item.rule.defaultDeductionPoints ?? 5 }}
            </AppButton>
          </div>

          <div class="ml-auto flex items-center gap-1">
            <template v-if="confirmingDeleteId === item.rule.id">
              <AppButton
                variant="danger"
                size="sm"
                :disabled="busy || offline"
                @click="confirmDelete(item.rule.id)"
              >
                Remove
              </AppButton>
              <AppButton variant="ghost" size="sm" @click="confirmingDeleteId = null">
                Cancel
              </AppButton>
            </template>
            <template v-else>
              <AppButton
                variant="ghost"
                size="sm"
                :aria-label="`Edit ${item.payload.title}`"
                :disabled="busy || offline"
                @click="emit('openEdit', item)"
              >
                <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
              </AppButton>
              <AppButton
                variant="ghost"
                size="sm"
                :aria-label="`Remove ${item.payload.title}`"
                :disabled="busy || offline"
                @click="confirmingDeleteId = item.rule.id"
              >
                <Trash2 class="h-3.5 w-3.5 text-danger" aria-hidden="true" />
              </AppButton>
            </template>
          </div>
        </div>
      </li>
    </TransitionGroup>
  </section>
</template>
