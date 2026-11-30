<script setup lang="ts">
import { Archive, CheckSquare, Pencil, Plus, Repeat, ShieldCheck } from "@lucide/vue";
import { computed } from "vue";
import type { DecryptedQuestItem } from "../../application/quests/quest-session";
import type { HouseholdProfile, HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import { formatRecurrenceSummary } from "../../domain/quests/recurrence";
import AppButton from "../components/ui/AppButton.vue";
import AppCard from "../components/ui/AppCard.vue";

const props = defineProps<{
  currentSlot: PartnerSlot;
  household: HouseholdSnapshot;
  profile: HouseholdProfile;
  items: readonly DecryptedQuestItem[];
  loading: boolean;
  busy: boolean;
}>();

const emit = defineEmits<{
  openCreate: [];
  openEdit: [item: DecryptedQuestItem];
  archive: [questId: string];
}>();

const isAssigner = computed(() => props.currentSlot === props.household.assignerSlot);
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <CheckSquare class="h-4 w-4 text-accent" />
        <h2 class="text-sm font-semibold text-ink">Quests</h2>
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
        :disabled="busy"
        @click="emit('openCreate')"
      >
        <Plus class="mr-1 h-3.5 w-3.5" />
        New Quest
      </AppButton>
    </div>

    <p v-if="items.length === 0 && !loading" class="py-6 text-center text-xs text-ink-subtle">
      <template v-if="isAssigner">
        No active quests yet. Tap <strong>New Quest</strong> to create one-off or recurring habits.
      </template>
      <template v-else>
        No open quests right now. Quests created by {{ profile.assignerRoleLabel }} will sync here
        live.
      </template>
    </p>

    <ul v-else class="space-y-3">
      <li
        v-for="item in items"
        :key="item.quest.id"
        data-testid="quest-item"
        class="rounded-2xl border border-border bg-surface p-3.5"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-semibold text-ink">{{ item.payload.title }}</p>
            <p
              v-if="item.payload.description.length > 0"
              class="text-xs leading-relaxed break-words text-ink-muted"
            >
              {{ item.payload.description }}
            </p>
          </div>
          <span
            class="shrink-0 rounded-full bg-positive/15 px-2.5 py-1 text-xs font-bold text-positive tabular-nums"
          >
            +{{ item.quest.points }} {{ profile.currencyEmoji }}
          </span>
        </div>

        <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-xs text-ink-muted"
            >
              <Repeat class="h-3 w-3 text-accent" />
              {{ formatRecurrenceSummary(item.quest.recurrence) }}
            </span>
            <span
              v-if="item.quest.requiresApproval"
              class="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning"
            >
              <ShieldCheck class="h-3 w-3" />
              Approval
            </span>
          </div>

          <div v-if="isAssigner" class="flex items-center gap-1">
            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`Edit ${item.payload.title}`"
              :disabled="busy"
              @click="emit('openEdit', item)"
            >
              <Pencil class="h-3.5 w-3.5" />
            </AppButton>
            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`Archive ${item.payload.title}`"
              :disabled="busy"
              @click="emit('archive', item.quest.id)"
            >
              <Archive class="h-3.5 w-3.5 text-danger" />
            </AppButton>
          </div>
        </div>
      </li>
    </ul>
  </AppCard>
</template>
