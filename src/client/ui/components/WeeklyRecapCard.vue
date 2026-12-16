<script setup lang="ts">
import { CheckCircle2, Flame, Gift, Sparkles } from "@lucide/vue";
import type { WeeklyRecapSummary } from "../../../shared/domain/activity/weekly-recap";
import type { HouseholdProfile } from "../../../shared/domain/household/household";

defineProps<{
  recap: WeeklyRecapSummary;
  profile: HouseholdProfile;
}>();
</script>

<template>
  <section data-testid="weekly-recap-card" class="space-y-3">
    <div class="flex items-baseline justify-between gap-2">
      <h2 class="text-[22px] font-bold tracking-tight text-ink">This week</h2>
      <span class="text-xs font-medium text-ink-subtle">Last {{ recap.windowDays }} days</span>
    </div>

    <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div class="rounded-[16px] border border-border bg-surface-card p-3.5">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Sparkles class="h-3.5 w-3.5 shrink-0 text-positive" aria-hidden="true" />
          <span class="truncate">{{ profile.currencyName }} earned</span>
        </p>
        <p class="mt-1.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
          {{ recap.starsEarned }} {{ profile.currencyEmoji }}
        </p>
      </div>

      <div class="rounded-[16px] border border-border bg-surface-card p-3.5">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <CheckCircle2 class="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="truncate">Tasks done</span>
        </p>
        <p class="mt-1.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
          {{ recap.tasksCompleted }}
        </p>
      </div>

      <div class="rounded-[16px] border border-border bg-surface-card p-3.5">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Flame class="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span class="truncate">Streaks</span>
        </p>
        <p class="mt-1.5 flex items-baseline gap-1.5">
          <span class="text-2xl font-bold tracking-tight text-ink tabular-nums">
            {{ recap.activeStreaks }}
          </span>
          <span v-if="recap.longestStreak > 0" class="text-xs text-ink-subtle tabular-nums">
            &middot; Best {{ recap.longestStreak }}
          </span>
        </p>
      </div>

      <div class="rounded-[16px] border border-border bg-surface-card p-3.5">
        <p class="flex items-center gap-1.5 text-xs text-ink-subtle">
          <Gift class="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span class="truncate">Rewards</span>
        </p>
        <p class="mt-1.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
          {{ recap.rewardsEnjoyed }}
        </p>
      </div>
    </div>
  </section>
</template>
