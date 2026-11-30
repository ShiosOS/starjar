<script setup lang="ts">
import { Check, RotateCcw } from "@lucide/vue";
import { ref } from "vue";
import type { DecryptedQuestItem } from "../../application/ports";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";
import AppSheet from "./ui/AppSheet.vue";

const props = defineProps<{
  open: boolean;
  mode: "complete" | "reject";
  item: DecryptedQuestItem | null;
  profile: HouseholdProfile;
  busy: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  confirm: [payload: { mode: "complete" | "reject"; item: DecryptedQuestItem; note: string }];
}>();

const note = ref("");

function submitForm(): void {
  if (props.item === null) {
    return;
  }
  emit("confirm", {
    mode: props.mode,
    item: props.item,
    note: note.value,
  });
}
</script>

<template>
  <AppSheet
    :open="open && item !== null"
    :title="
      mode === 'complete'
        ? item?.quest.requiresApproval
          ? 'Submit Task'
          : 'Complete Task'
        : 'Send Task Back'
    "
    @update:open="emit('update:open', $event)"
  >
    <form v-if="item !== null" class="space-y-4" @submit.prevent="submitForm">
      <div class="rounded-2xl border border-border bg-surface p-3.5">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
          <span
            class="shrink-0 rounded-full bg-positive/15 px-2.5 py-0.5 text-xs font-bold text-positive tabular-nums"
          >
            +{{ item.quest.points }} {{ profile.currencyEmoji }}
          </span>
        </div>
        <p
          v-if="mode === 'reject' && item.pendingNote !== null"
          class="mt-2 rounded-xl bg-surface-card px-3 py-2 text-xs text-ink-muted"
        >
          Note: &ldquo;{{ item.pendingNote }}&rdquo;
        </p>
      </div>

      <AppInput
        id="quest-action-note"
        v-model="note"
        :label="mode === 'complete' ? 'Note' : 'Feedback'"
        :placeholder="
          mode === 'complete'
            ? 'All done and tidied up!'
            : 'Almost there — please wipe down the counter too'
        "
        :maxlength="280"
        :disabled="busy"
      />

      <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
        {{ errorMessage }}
      </p>

      <AppButton
        type="submit"
        :variant="mode === 'complete' ? 'primary' : 'danger'"
        block
        :disabled="busy"
      >
        <Check v-if="mode === 'complete'" class="mr-1.5 h-4 w-4" />
        <RotateCcw v-else class="mr-1.5 h-4 w-4" />
        {{
          busy
            ? "Saving..."
            : mode === "complete"
              ? item.quest.requiresApproval
                ? "Submit Task"
                : `Done · +${item.quest.points} ${profile.currencyName}`
              : "Send Back"
        }}
      </AppButton>
    </form>
  </AppSheet>
</template>
