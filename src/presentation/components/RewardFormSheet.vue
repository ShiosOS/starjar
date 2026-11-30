<script setup lang="ts">
import { computed, ref } from "vue";
import type {
  DecryptedRewardItem,
  RewardDraftInput,
} from "../../application/rewards/reward-session";
import type { HouseholdProfile } from "../../domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const PRESET_COSTS = [25, 50, 100, 200] as const;

const props = defineProps<{
  open: boolean;
  editingItem: DecryptedRewardItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { rewardId: string | null; draft: RewardDraftInput }];
}>();

const title = ref(props.editingItem?.payload.title ?? "");
const description = ref(props.editingItem?.payload.description ?? "");
const costText = ref(String(props.editingItem?.reward.cost ?? 50));
const stockText = ref(
  props.editingItem?.reward.stockRemaining !== null &&
    props.editingItem?.reward.stockRemaining !== undefined
    ? String(props.editingItem.reward.stockRemaining)
    : "",
);
const cooldownText = ref(
  props.editingItem?.reward.cooldownHours !== null &&
    props.editingItem?.reward.cooldownHours !== undefined
    ? String(props.editingItem.reward.cooldownHours)
    : "",
);
const active = ref(props.editingItem?.reward.active ?? true);

const parsedCost = computed(() => {
  const num = Number(costText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const parsedStock = computed<number | null | "invalid">(() => {
  const raw = stockText.value.trim();
  if (raw === "") {
    return null;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 && num <= 10_000 ? num : "invalid";
});

const parsedCooldown = computed<number | null | "invalid">(() => {
  const raw = cooldownText.value.trim();
  if (raw === "") {
    return null;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num >= 1 && num <= 720 ? num : "invalid";
});

const canSubmit = computed(
  () =>
    !props.busy &&
    title.value.trim().length > 0 &&
    parsedCost.value !== null &&
    parsedStock.value !== "invalid" &&
    parsedCooldown.value !== "invalid",
);

function sanitizeDigits(event: Event): string | null {
  const target = event.target;
  return target instanceof HTMLInputElement ? target.value.replace(/[^0-9]/g, "") : null;
}

function handleCostInput(event: Event): void {
  const digits = sanitizeDigits(event);
  if (digits !== null) {
    costText.value = digits;
  }
}

function handleStockInput(event: Event): void {
  const digits = sanitizeDigits(event);
  if (digits !== null) {
    stockText.value = digits;
  }
}

function handleCooldownInput(event: Event): void {
  const digits = sanitizeDigits(event);
  if (digits !== null) {
    cooldownText.value = digits;
  }
}

function submitForm(): void {
  if (
    parsedCost.value === null ||
    parsedStock.value === "invalid" ||
    parsedCooldown.value === "invalid"
  ) {
    return;
  }
  emit("submit", {
    rewardId: props.editingItem?.reward.id ?? null,
    draft: {
      title: title.value,
      description: description.value,
      cost: parsedCost.value,
      stockRemaining: parsedStock.value,
      cooldownHours: parsedCooldown.value,
      active: active.value,
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="editingItem === null ? 'New Reward' : 'Edit Reward'"
    description="Reward title and description are end-to-end encrypted on your device."
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitForm">
      <AppInput
        id="reward-title"
        v-model="title"
        label="Reward Title (E2EE)"
        placeholder="30-Minute Shoulder Massage"
        :maxlength="80"
        :disabled="busy"
      />

      <label for="reward-description" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">Description (optional, E2EE)</span>
        <textarea
          id="reward-description"
          v-model="description"
          rows="2"
          maxlength="500"
          :disabled="busy"
          placeholder="Redeemable any evening with scented oil"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-base text-ink outline-none placeholder:text-ink-subtle focus:border-accent"
        />
      </label>

      <div class="space-y-2">
        <span class="block text-xs font-medium text-ink-muted">
          Cost ({{ profile.currencyEmoji }} {{ profile.currencyName }})
        </span>
        <div class="grid grid-cols-4 gap-2">
          <button
            v-for="preset in PRESET_COSTS"
            :key="preset"
            type="button"
            :class="[
              'rounded-xl border py-1.5 text-xs font-semibold transition',
              costText === String(preset)
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="costText = String(preset)"
          >
            {{ preset }}
          </button>
        </div>
        <input
          id="reward-cost"
          aria-label="Reward Cost"
          type="text"
          inputmode="numeric"
          :value="costText"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent"
          @input="handleCostInput"
        />
      </div>

      <div class="grid grid-cols-2 gap-3">
        <label for="reward-stock" class="block space-y-1.5">
          <span class="block text-xs font-medium text-ink-muted">Stock Limit (optional)</span>
          <input
            id="reward-stock"
            type="text"
            inputmode="numeric"
            placeholder="Unlimited"
            :value="stockText"
            :disabled="busy"
            class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-base text-ink tabular-nums outline-none placeholder:text-ink-subtle focus:border-accent"
            @input="handleStockInput"
          />
        </label>

        <label for="reward-cooldown" class="block space-y-1.5">
          <span class="block text-xs font-medium text-ink-muted">Cooldown Hours</span>
          <input
            id="reward-cooldown"
            type="text"
            inputmode="numeric"
            placeholder="None"
            :value="cooldownText"
            :disabled="busy"
            class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-base text-ink tabular-nums outline-none placeholder:text-ink-subtle focus:border-accent"
            @input="handleCooldownInput"
          />
        </label>
      </div>

      <button
        v-if="editingItem !== null"
        type="button"
        data-testid="toggle-reward-active"
        :class="[
          'flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-xs font-medium transition',
          active
            ? 'border-positive/40 bg-positive/10 text-ink'
            : 'border-border bg-surface text-ink-muted',
        ]"
        @click="active = !active"
      >
        <span>Available in Shop</span>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-xs font-semibold',
            active ? 'bg-positive text-surface' : 'bg-surface-card text-ink-subtle',
          ]"
        >
          {{ active ? "Active" : "Paused" }}
        </span>
      </button>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton type="submit" variant="primary" block :disabled="!canSubmit">
        {{
          busy
            ? "Encrypting & Saving..."
            : editingItem === null
              ? "Add Reward to Shop"
              : "Save Reward"
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
