<script setup lang="ts">
import { Minus, Plus, Sparkles, X } from "@lucide/vue";
import { computed, ref } from "vue";
import type { PointAdjustmentKind } from "../../../shared/domain/activity/activity-entry";
import {
  HOUSEHOLD_PROFILE_LIMITS,
  resolveQuickNotePresets,
  type HouseholdProfile,
  type QuickNotePreset,
} from "../../../shared/domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const PRESET_AMOUNTS = [5, 10, 20, 50] as const;

const props = defineProps<{
  open: boolean;
  initialKind: PointAdjustmentKind;
  currentBalance: number;
  profile: HouseholdProfile;
  busy: boolean;
  offline: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { kind: PointAdjustmentKind; amount: number; note: string }];
  savePresets: [presets: readonly QuickNotePreset[]];
}>();

const kind = ref<PointAdjustmentKind>(props.initialKind);
const amountText = ref("10");
const note = ref("");

const editingPresets = ref(false);
const effectiveEditingPresets = computed(() => !props.offline && editingPresets.value);
const newPresetKind = ref<PointAdjustmentKind>("bonus");
const newPresetAmountText = ref("5");
const newPresetLabel = ref("");

const quickNotes = computed(() => resolveQuickNotePresets(props.profile));

const parsedAmount = computed(() => {
  const num = Number(amountText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const parsedNewPresetAmount = computed(() => {
  const num = Number(newPresetAmountText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const canAddPreset = computed(
  () =>
    !props.busy &&
    !props.offline &&
    quickNotes.value.length < HOUSEHOLD_PROFILE_LIMITS.maxQuickNotes &&
    parsedNewPresetAmount.value !== null &&
    newPresetLabel.value.trim().length > 0,
);

const projectedBalance = computed(() => {
  if (parsedAmount.value === null) {
    return props.currentBalance;
  }
  return kind.value === "bonus"
    ? props.currentBalance + parsedAmount.value
    : props.currentBalance - parsedAmount.value;
});

function handleAmountInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const digits = target.value.replace(/[^0-9]/g, "");
    target.value = digits;
    amountText.value = digits;
  }
}

function handleNewPresetAmountInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const digits = target.value.replace(/[^0-9]/g, "");
    target.value = digits;
    newPresetAmountText.value = digits;
  }
}

function applyQuickNote(preset: QuickNotePreset): void {
  if (props.busy) {
    return;
  }
  emit("submit", {
    kind: preset.kind,
    amount: preset.amount,
    note: preset.label,
  });
}

function removePreset(presetId: string): void {
  if (props.busy || props.offline) {
    return;
  }
  const next = quickNotes.value.filter((preset) => preset.id !== presetId);
  emit("savePresets", next);
}

function addPreset(): void {
  if (!canAddPreset.value) {
    return;
  }
  const amount = parsedNewPresetAmount.value;
  const label = newPresetLabel.value.trim();
  if (amount === null || label.length === 0) {
    return;
  }
  const next: QuickNotePreset[] = [
    ...quickNotes.value,
    {
      id: `preset-${crypto.randomUUID().slice(0, 8)}`,
      kind: newPresetKind.value,
      amount,
      label,
    },
  ];
  newPresetLabel.value = "";
  emit("savePresets", next);
}

function submitForm(): void {
  if (props.busy || parsedAmount.value === null) {
    return;
  }
  emit("submit", {
    kind: kind.value,
    amount: parsedAmount.value,
    note: note.value,
  });
}

function modeButtonClass(target: PointAdjustmentKind): string {
  if (kind.value !== target) {
    return "text-ink-muted hover:text-ink";
  }
  return target === "bonus" ? "bg-accent text-accent-ink" : "bg-danger text-accent-ink";
}
</script>

<template>
  <AppSheet :open="open" title="Give or take" @update:open="emit('update:open', $event)">
    <div class="space-y-4">
      <div class="space-y-2.5 rounded-[18px] border border-border bg-surface-card p-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Sparkles class="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Quick notes</span>
            <span class="font-normal text-ink-subtle">&middot; One tap</span>
          </span>
          <button
            type="button"
            data-testid="quick-notes-edit-toggle"
            class="text-xs font-semibold text-accent transition hover:underline disabled:opacity-50"
            :disabled="busy || offline"
            @click="editingPresets = !editingPresets"
          >
            {{ effectiveEditingPresets ? "Done" : "Edit" }}
          </button>
        </div>

        <div v-if="quickNotes.length > 0" class="flex flex-wrap gap-1.5">
          <div
            v-for="preset in quickNotes"
            :key="preset.id"
            class="inline-flex items-center overflow-hidden rounded-full border border-border bg-surface"
          >
            <button
              type="button"
              data-testid="quick-note-chip"
              :disabled="busy || effectiveEditingPresets"
              class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-accent-soft/60 disabled:opacity-70"
              @click="applyQuickNote(preset)"
            >
              <span
                :class="[
                  'font-bold tabular-nums',
                  preset.kind === 'bonus' ? 'text-positive' : 'text-danger',
                ]"
              >
                {{ preset.kind === "bonus" ? "+" : "-" }}{{ preset.amount }}
              </span>
              <span>{{ preset.label }}</span>
            </button>
            <button
              v-if="effectiveEditingPresets"
              type="button"
              :aria-label="`Remove ${preset.label}`"
              :disabled="busy || offline"
              class="border-l border-border px-2 py-1.5 text-ink-subtle transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
              @click="removePreset(preset.id)"
            >
              <X class="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
        <p v-else class="text-xs text-ink-subtle">No quick notes yet. Select Edit to add one.</p>

        <div
          v-if="effectiveEditingPresets"
          class="space-y-2 border-t border-border pt-2.5"
          data-testid="quick-notes-editor"
        >
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              :class="[
                'rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition',
                newPresetKind === 'bonus'
                  ? 'border-positive/40 bg-positive/15 text-positive'
                  : 'border-border bg-surface text-ink-muted',
              ]"
              @click="newPresetKind = 'bonus'"
            >
              + Bonus
            </button>
            <button
              type="button"
              :class="[
                'rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition',
                newPresetKind === 'deduction'
                  ? 'border-danger/40 bg-danger/15 text-danger'
                  : 'border-border bg-surface text-ink-muted',
              ]"
              @click="newPresetKind = 'deduction'"
            >
              - Deduct
            </button>
            <input
              aria-label="Quick note amount"
              type="text"
              inputmode="numeric"
              :value="newPresetAmountText"
              :disabled="busy || offline"
              class="w-16 rounded-xl border border-border bg-surface px-2 py-1.5 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent sm:text-xs"
              @input="handleNewPresetAmountInput"
            />
          </div>
          <div class="flex items-center gap-1.5">
            <input
              v-model="newPresetLabel"
              aria-label="Quick note label"
              type="text"
              placeholder="Unloaded dishwasher"
              :maxlength="HOUSEHOLD_PROFILE_LIMITS.quickNoteLabel"
              :disabled="busy || offline"
              class="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-base text-ink outline-none placeholder:text-ink-subtle focus:border-accent sm:text-xs"
            />
            <AppButton
              type="button"
              variant="secondary"
              size="sm"
              :disabled="!canAddPreset"
              @click="addPreset"
            >
              Add
            </AppButton>
          </div>
        </div>
      </div>

      <form class="space-y-4" @submit.prevent="submitForm">
        <div class="grid grid-cols-2 rounded-[14px] border border-border bg-surface-card p-1">
          <button
            type="button"
            :class="[
              'inline-flex items-center justify-center rounded-[10px] py-2 text-xs font-semibold transition',
              modeButtonClass('bonus'),
            ]"
            @click="kind = 'bonus'"
          >
            <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Bonus
          </button>
          <button
            type="button"
            :class="[
              'inline-flex items-center justify-center rounded-[10px] py-2 text-xs font-semibold transition',
              modeButtonClass('deduction'),
            ]"
            @click="kind = 'deduction'"
          >
            <Minus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Deduct
          </button>
        </div>

        <label for="adjust-amount" class="block space-y-1 text-center">
          <span class="block text-xs font-semibold text-ink-muted">Amount</span>
          <input
            id="adjust-amount"
            type="text"
            inputmode="numeric"
            :value="amountText"
            :disabled="busy"
            class="w-full rounded-[16px] border border-border bg-surface-card px-4 py-3 text-center text-5xl leading-none font-bold tracking-tight text-ink tabular-nums outline-none focus:border-accent"
            @input="handleAmountInput"
          />
        </label>

        <div class="flex flex-wrap justify-center gap-2">
          <button
            v-for="preset in PRESET_AMOUNTS"
            :key="preset"
            type="button"
            :class="[
              'rounded-full border px-4 py-1.5 text-xs font-semibold transition',
              amountText === String(preset)
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface-card text-ink-muted hover:text-ink',
            ]"
            @click="amountText = String(preset)"
          >
            {{ kind === "bonus" ? "+" : "-" }}{{ preset }}
          </button>
        </div>

        <AppInput
          id="adjust-note"
          v-model="note"
          label="Note"
          :placeholder="kind === 'bonus' ? 'Helped with dinner' : 'Forgot chore'"
          :maxlength="280"
          :disabled="busy"
        />

        <div
          class="flex items-center justify-between rounded-[14px] border border-border bg-surface-card px-4 py-2.5 text-xs"
        >
          <span class="font-medium text-ink-muted">New balance</span>
          <span
            :class="['font-bold tabular-nums', projectedBalance < 0 ? 'text-danger' : 'text-ink']"
          >
            {{ projectedBalance }} {{ profile.currencyEmoji }} {{ profile.currencyName }}
          </span>
        </div>

        <p v-if="errorMessage !== null" role="alert" class="text-xs font-medium text-danger">
          {{ errorMessage }}
        </p>

        <AppButton
          type="submit"
          :variant="kind === 'bonus' ? 'primary' : 'danger'"
          block
          class="min-h-12 text-base"
          :disabled="busy || parsedAmount === null"
        >
          {{
            busy
              ? "Saving..."
              : kind === "bonus"
                ? `Award +${parsedAmount ?? 0} ${profile.currencyName}`
                : `Deduct -${parsedAmount ?? 0} ${profile.currencyName}`
          }}
        </AppButton>
      </form>
    </div>
  </AppSheet>
</template>
