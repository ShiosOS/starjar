<script setup lang="ts">
import { ref } from "vue";
import {
  HOUSEHOLD_PRESETS,
  HOUSEHOLD_PROFILE_LIMITS,
  type HouseholdPreset,
  type HouseholdPresetId,
  type HouseholdProfile,
} from "../../../shared/domain/household/household";
import AppInput from "./ui/AppInput.vue";

const props = defineProps<{
  idPrefix: string;
  modelValue: HouseholdProfile;
  disabled: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [profile: HouseholdProfile];
}>();

const selectedPreset = ref<HouseholdPresetId | null>(null);

function applyPreset(preset: HouseholdPreset): void {
  selectedPreset.value = preset.id;
  if (preset.profile !== null) {
    emit("update:modelValue", {
      ...preset.profile,
      ...(props.modelValue.quickNotes !== undefined
        ? { quickNotes: props.modelValue.quickNotes }
        : {}),
    });
  }
}

function updateField<K extends keyof HouseholdProfile>(key: K, value: HouseholdProfile[K]): void {
  selectedPreset.value = "custom";
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}
</script>

<template>
  <div class="space-y-3">
    <div class="space-y-1.5">
      <span class="block text-xs font-medium text-ink-muted">Household Preset</span>
      <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <button
          v-for="preset in HOUSEHOLD_PRESETS"
          :key="preset.id"
          type="button"
          :disabled="disabled"
          :data-testid="`preset-${preset.id}`"
          :class="[
            'rounded-xl border px-2.5 py-2 text-xs font-semibold transition',
            selectedPreset === preset.id
              ? 'border-accent bg-accent-soft text-ink'
              : 'border-border bg-surface text-ink-muted hover:text-ink',
          ]"
          @click="applyPreset(preset)"
        >
          {{ preset.label }}
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-member-a`"
        :model-value="modelValue.memberAName"
        label="First Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.memberAName"
        :disabled="disabled"
        @update:model-value="updateField('memberAName', $event)"
      />
      <AppInput
        :id="`${idPrefix}-member-b`"
        :model-value="modelValue.memberBName"
        label="Second Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.memberBName"
        :disabled="disabled"
        @update:model-value="updateField('memberBName', $event)"
      />
    </div>

    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-assigner-label`"
        :model-value="modelValue.assignerRoleLabel"
        label="Organizer Title"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.assignerRoleLabel"
        :disabled="disabled"
        @update:model-value="updateField('assignerRoleLabel', $event)"
      />
      <AppInput
        :id="`${idPrefix}-earner-label`"
        :model-value="modelValue.earnerRoleLabel"
        label="Earner Title"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.earnerRoleLabel"
        :disabled="disabled"
        @update:model-value="updateField('earnerRoleLabel', $event)"
      />
    </div>

    <div class="grid grid-cols-3 gap-3">
      <div class="col-span-2">
        <AppInput
          :id="`${idPrefix}-currency-name`"
          :model-value="modelValue.currencyName"
          label="Points Label"
          :maxlength="HOUSEHOLD_PROFILE_LIMITS.currencyName"
          :disabled="disabled"
          @update:model-value="updateField('currencyName', $event)"
        />
      </div>
      <AppInput
        :id="`${idPrefix}-currency-emoji`"
        :model-value="modelValue.currencyEmoji"
        label="Emoji"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.currencyEmoji"
        :disabled="disabled"
        @update:model-value="updateField('currencyEmoji', $event)"
      />
    </div>
  </div>
</template>
