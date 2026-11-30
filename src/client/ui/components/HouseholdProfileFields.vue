<script setup lang="ts">
import {
  HOUSEHOLD_PROFILE_LIMITS,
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

function updateField<K extends keyof HouseholdProfile>(key: K, value: HouseholdProfile[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-partner-a`"
        :model-value="modelValue.partnerAName"
        label="Partner A Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.partnerAName"
        :disabled="disabled"
        @update:model-value="updateField('partnerAName', $event)"
      />
      <AppInput
        :id="`${idPrefix}-partner-b`"
        :model-value="modelValue.partnerBName"
        label="Partner B Name"
        :maxlength="HOUSEHOLD_PROFILE_LIMITS.partnerBName"
        :disabled="disabled"
        @update:model-value="updateField('partnerBName', $event)"
      />
    </div>

    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :id="`${idPrefix}-assigner-label`"
        :model-value="modelValue.assignerRoleLabel"
        label="Assigner Title"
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
          label="Currency Name"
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
