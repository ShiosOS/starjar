<script setup lang="ts">
import { CalendarDays, CheckCircle2, Flame, Gift, Sparkles } from "@lucide/vue";
import type { WeeklyRecapSummary } from "../../../shared/domain/activity/weekly-recap";
import type { HouseholdProfile } from "../../../shared/domain/household/household";

defineProps<{
  recap: WeeklyRecapSummary;
  profile: HouseholdProfile;
}>();
</script>

<template>
  <section data-testid="weekly-recap-card" class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <CalendarDays class="h-4 w-4 text-accent" aria-hidden="true" />
        <h2 class="text-sm font-semibold text-ink">This week</h2>
      </div>
      <span class="text-xs text-ink-subtle">Last {{ recap.windowDays }} days</span>
    </div>

    <div class="grid grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-4">
      <div class="bg-surface px-3 py-3">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Sparkles class="h-3.5 w-3.5 shrink-0 text-positive" aria-hidden="true" />
          <span class="truncate">{{ profile.currencyName }} earned</span>
        </p>
        <p class="sj-balance-num mt-1 text-xl font-medium text-ink tabular-nums">
          {{ recap.starsEarned }} {{ profile.currencyEmoji }}
        </p>
      </div>

      <div class="bg-surface px-3 py-3">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <CheckCircle2 class="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="truncate">Tasks completed</span>
        </p>
        <p class="sj-balance-num mt-1 text-xl font-medium text-ink tabular-nums">
          {{ recap.tasksCompleted }}
        </p>
      </div>

      <div class="bg-surface px-3 py-3">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Flame class="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span class="truncate">Active streaks</span>
        </p>
        <p class="mt-1 flex items-baseline gap-1.5">
          <span class="sj-balance-num text-xl font-medium text-ink tabular-nums">
            {{ recap.activeStreaks }}
          </span>
          <span v-if="recap.longestStreak > 0" class="text-xs text-ink-subtle tabular-nums">
            &middot; Best {{ recap.longestStreak }}
          </span>
        </p>
      </div>

      <div class="bg-surface px-3 py-3">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Gift class="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="truncate">Rewards redeemed</span>
        </p>
        <p class="sj-balance-num mt-1 text-xl font-medium text-ink tabular-nums">
          {{ recap.rewardsEnjoyed }}
        </p>
      </div>
    </div>
  </section>
</template>
