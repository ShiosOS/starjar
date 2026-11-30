<script setup lang="ts">
import { Archive, ShieldCheck } from "@lucide/vue";
import { computed, ref } from "vue";
import type { DecryptedQuestItem, QuestDraftInput } from "../../application/ports";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import {
  computeLocalDateKey,
  type RecurrenceSchedule,
  type RecurrenceType,
  type WeekdayNumber,
} from "../../../shared/domain/quests/recurrence";
import { assertNever } from "../../../shared/domain/shared/exhaustive";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const PRESET_POINTS = [5, 10, 15, 25, 50] as const;

const RECURRENCE_OPTIONS: readonly { readonly value: RecurrenceType; readonly label: string }[] = [
  { value: "none", label: "One-off" },
  { value: "daily", label: "Daily" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Weekly" },
  { value: "interval", label: "Interval" },
];

const WEEKDAYS: readonly { readonly value: WeekdayNumber; readonly short: string }[] = [
  { value: 0, short: "Su" },
  { value: 1, short: "Mo" },
  { value: 2, short: "Tu" },
  { value: 3, short: "We" },
  { value: 4, short: "Th" },
  { value: 5, short: "Fr" },
  { value: 6, short: "Sa" },
];

const props = defineProps<{
  open: boolean;
  editingItem: DecryptedQuestItem | null;
  profile: HouseholdProfile;
  timezone: string;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: { questId: string | null; draft: QuestDraftInput }];
  archive: [questId: string];
}>();

const initialRecurrence = props.editingItem?.quest.recurrence ?? { type: "none" };

const title = ref(props.editingItem?.payload.title ?? "");
const description = ref(props.editingItem?.payload.description ?? "");
const pointsText = ref(String(props.editingItem?.quest.points ?? 10));
const requiresApproval = ref(props.editingItem?.quest.requiresApproval ?? false);
const recurrenceType = ref<RecurrenceType>(initialRecurrence.type);

const selectedWeekdays = ref<WeekdayNumber[]>(
  initialRecurrence.type === "weekdays" ? [...initialRecurrence.days] : [1, 3, 5],
);
const weeklyDay = ref<WeekdayNumber>(
  initialRecurrence.type === "weekly" ? initialRecurrence.dayOfWeek : 0,
);
const intervalDaysText = ref(
  String(initialRecurrence.type === "interval" ? initialRecurrence.everyDays : 3),
);
const intervalAnchorDate = ref(
  initialRecurrence.type === "interval"
    ? initialRecurrence.anchorDate
    : computeLocalDateKey(Date.now(), props.timezone),
);

const parsedPoints = computed(() => {
  const num = Number(pointsText.value.trim());
  return Number.isInteger(num) && num > 0 ? num : null;
});

const parsedIntervalDays = computed(() => {
  const num = Number(intervalDaysText.value.trim());
  return Number.isInteger(num) && num >= 2 && num <= 365 ? num : null;
});

const builtRecurrence = computed<RecurrenceSchedule | null>(() => {
  switch (recurrenceType.value) {
    case "none":
      return { type: "none" };
    case "daily":
      return { type: "daily" };
    case "weekdays":
      return selectedWeekdays.value.length > 0
        ? { type: "weekdays", days: [...selectedWeekdays.value] }
        : null;
    case "weekly":
      return { type: "weekly", dayOfWeek: weeklyDay.value };
    case "interval":
      return parsedIntervalDays.value !== null
        ? {
            type: "interval",
            everyDays: parsedIntervalDays.value,
            anchorDate: intervalAnchorDate.value,
          }
        : null;
    default:
      return assertNever(recurrenceType.value, "Unhandled recurrence type");
  }
});

const canSubmit = computed(
  () =>
    !props.busy &&
    title.value.trim().length > 0 &&
    parsedPoints.value !== null &&
    builtRecurrence.value !== null,
);

function sanitizeDigits(event: Event): string | null {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    return target.value.replace(/[^0-9]/g, "");
  }
  return null;
}

function handlePointsInput(event: Event): void {
  const digits = sanitizeDigits(event);
  if (digits !== null) {
    pointsText.value = digits;
  }
}

function handleIntervalInput(event: Event): void {
  const digits = sanitizeDigits(event);
  if (digits !== null) {
    intervalDaysText.value = digits;
  }
}

function toggleWeekday(day: WeekdayNumber): void {
  if (selectedWeekdays.value.includes(day)) {
    selectedWeekdays.value = selectedWeekdays.value.filter((d) => d !== day);
  } else {
    selectedWeekdays.value = [...selectedWeekdays.value, day].sort((a, b) => a - b);
  }
}

function submitForm(): void {
  if (parsedPoints.value === null || builtRecurrence.value === null) {
    return;
  }
  emit("submit", {
    questId: props.editingItem?.quest.id ?? null,
    draft: {
      title: title.value,
      description: description.value,
      points: parsedPoints.value,
      requiresApproval: requiresApproval.value,
      recurrence: builtRecurrence.value,
    },
  });
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="editingItem === null ? 'New Quest' : 'Edit Quest'"
    description="Title and description are end-to-end encrypted before leaving your device."
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4" @submit.prevent="submitForm">
      <AppInput
        id="quest-title"
        v-model="title"
        label="Quest Title (E2EE)"
        placeholder="Unload the dishwasher"
        :maxlength="80"
        :disabled="busy"
      />

      <label for="quest-description" class="block space-y-1.5">
        <span class="block text-xs font-medium text-ink-muted">Description (optional, E2EE)</span>
        <textarea
          id="quest-description"
          v-model="description"
          rows="2"
          maxlength="500"
          :disabled="busy"
          placeholder="Put everything away neatly before bedtime"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-base text-ink outline-none placeholder:text-ink-subtle focus:border-accent"
        />
      </label>

      <div class="space-y-2">
        <span class="block text-xs font-medium text-ink-muted">
          Reward ({{ profile.currencyEmoji }} {{ profile.currencyName }})
        </span>
        <div class="grid grid-cols-5 gap-1.5">
          <button
            v-for="preset in PRESET_POINTS"
            :key="preset"
            type="button"
            :class="[
              'rounded-xl border py-1.5 text-xs font-semibold transition',
              pointsText === String(preset)
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="pointsText = String(preset)"
          >
            +{{ preset }}
          </button>
        </div>
        <input
          id="quest-points"
          aria-label="Quest Points"
          type="text"
          inputmode="numeric"
          :value="pointsText"
          :disabled="busy"
          class="w-full rounded-2xl border border-border bg-surface px-3.5 py-2 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent"
          @input="handlePointsInput"
        />
      </div>

      <div class="space-y-2">
        <span class="block text-xs font-medium text-ink-muted">Schedule</span>
        <div class="grid grid-cols-5 gap-1">
          <button
            v-for="opt in RECURRENCE_OPTIONS"
            :key="opt.value"
            type="button"
            :data-testid="`recurrence-${opt.value}`"
            :class="[
              'rounded-xl border px-1 py-2 text-xs font-semibold transition',
              recurrenceType === opt.value
                ? 'border-accent bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="recurrenceType = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>

        <div v-if="recurrenceType === 'weekdays'" class="grid grid-cols-7 gap-1 pt-1">
          <button
            v-for="day in WEEKDAYS"
            :key="day.value"
            type="button"
            :data-testid="`weekday-${day.value}`"
            :class="[
              'rounded-xl border py-2 text-xs font-semibold transition',
              selectedWeekdays.includes(day.value)
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="toggleWeekday(day.value)"
          >
            {{ day.short }}
          </button>
        </div>

        <div v-else-if="recurrenceType === 'weekly'" class="grid grid-cols-7 gap-1 pt-1">
          <button
            v-for="day in WEEKDAYS"
            :key="day.value"
            type="button"
            :class="[
              'rounded-xl border py-2 text-xs font-semibold transition',
              weeklyDay === day.value
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-border bg-surface text-ink-muted',
            ]"
            @click="weeklyDay = day.value"
          >
            {{ day.short }}
          </button>
        </div>

        <label
          v-else-if="recurrenceType === 'interval'"
          for="quest-interval-days"
          class="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-xs"
        >
          <span class="text-ink-muted">Repeat every (days)</span>
          <input
            id="quest-interval-days"
            type="text"
            inputmode="numeric"
            :value="intervalDaysText"
            :disabled="busy"
            class="w-20 rounded-xl border border-border bg-surface-card px-2 py-1 text-center text-base font-bold text-ink tabular-nums outline-none focus:border-accent"
            @input="handleIntervalInput"
          />
        </label>
      </div>

      <button
        type="button"
        data-testid="toggle-approval"
        :class="[
          'flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition',
          requiresApproval
            ? 'border-accent bg-accent-soft text-ink'
            : 'border-border bg-surface text-ink-muted',
        ]"
        @click="requiresApproval = !requiresApproval"
      >
        <span class="flex items-center gap-2 text-xs font-medium">
          <ShieldCheck class="h-4 w-4 text-accent" />
          Requires {{ profile.assignerRoleLabel }} approval
        </span>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-xs font-semibold',
            requiresApproval ? 'bg-accent text-accent-ink' : 'bg-surface-card text-ink-subtle',
          ]"
        >
          {{ requiresApproval ? "On" : "Off" }}
        </span>
      </button>

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <div class="space-y-2">
        <AppButton type="submit" variant="primary" block :disabled="!canSubmit">
          {{
            busy ? "Encrypting & Saving..." : editingItem === null ? "Create Quest" : "Save Quest"
          }}
        </AppButton>

        <AppButton
          v-if="editingItem !== null"
          type="button"
          variant="ghost"
          size="sm"
          block
          :disabled="busy"
          @click="emit('archive', editingItem.quest.id)"
        >
          <Archive class="mr-1.5 h-3.5 w-3.5 text-danger" />
          <span class="text-danger">Archive Quest</span>
        </AppButton>
      </div>
    </form>
  </AppSheet>
</template>
