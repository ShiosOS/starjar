<script setup lang="ts">
import { Bell, BellOff, EyeOff, Send, ShieldCheck } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import {
  DEFAULT_DISCREET_CONFIG,
  resolveNotificationDisplay,
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  type NotificationEventType,
} from "../../../shared/domain/notifications/notification-event";
import type {
  BrowserNotificationPermission,
  BrowserPushSubscriptionKeys,
  PushConfigDto,
} from "../../application/ports";
import { useApp } from "../stores/use-app";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";
import AppInput from "./ui/AppInput.vue";

const EVENT_LABELS: Readonly<Record<NotificationEventType, string>> = {
  quest_submitted: "Task submitted",
  quest_approved: "Task approved",
  quest_rejected: "Task sent back",
  points_adjusted: "Bonus / deduct",
  reward_redeemed: "Reward redeemed",
  reward_fulfilled: "Reward delivered",
  role_swapped: "Role swap",
  test_push: "Test alert",
};

const props = defineProps<{
  profile: HouseholdProfile;
}>();

const { controller, browserPush } = useApp();

const pushConfig = ref<PushConfigDto>({ vapidPublicKey: null, configured: false });
const permission = ref<BrowserNotificationPermission>(browserPush.getPermission());
const activeSubscription = ref<BrowserPushSubscriptionKeys | null>(null);
const enabledEvents = ref<readonly NotificationEventType[]>([...SUBSCRIBABLE_NOTIFICATION_EVENTS]);

const discreetEnabled = ref(DEFAULT_DISCREET_CONFIG.enabled);
const coverTitle = ref(DEFAULT_DISCREET_CONFIG.coverTitle);
const coverBody = ref(DEFAULT_DISCREET_CONFIG.coverBody);

const loading = ref(true);
const pushBusy = ref(false);
const discreetBusy = ref(false);
const statusMessage = ref<string | null>(null);
const errorMessage = ref<string | null>(null);
const discreetSavedMessage = ref<string | null>(null);

const pushSupported = browserPush.isSupported();

const previewDisplay = computed(() =>
  resolveNotificationDisplay({
    discreet: {
      enabled: discreetEnabled.value,
      coverTitle: coverTitle.value.trim() || DEFAULT_DISCREET_CONFIG.coverTitle,
      coverBody: coverBody.value.trim() || DEFAULT_DISCREET_CONFIG.coverBody,
    },
    decrypted: {
      title: `${props.profile.currencyEmoji} +25 ${props.profile.currencyName}`,
      body: "Morning Tidying approved!",
    },
  }),
);

async function loadState(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const [cfg, discreet, browserSub] = await Promise.all([
      controller.getPushConfig().catch(() => ({ vapidPublicKey: null, configured: false })),
      controller.loadDiscreetConfig(),
      browserPush.getCurrentSubscription().catch(() => null),
    ]);
    pushConfig.value = cfg;
    discreetEnabled.value = discreet.enabled;
    coverTitle.value = discreet.coverTitle;
    coverBody.value = discreet.coverBody;
    activeSubscription.value = browserSub;
    permission.value = browserPush.getPermission();
    enabledEvents.value = await controller
      .getActivePushEvents(browserSub?.endpoint ?? null)
      .catch(() => [...SUBSCRIBABLE_NOTIFICATION_EVENTS]);
  } finally {
    loading.value = false;
  }
}

async function handleEnablePush(): Promise<void> {
  if (pushConfig.value.vapidPublicKey === null) {
    errorMessage.value = "Push alerts are not configured on this server yet.";
    return;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const sub = await browserPush.subscribe(pushConfig.value.vapidPublicKey);
    await controller.savePushSubscription({
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      enabledEvents: enabledEvents.value,
    });
    activeSubscription.value = sub;
    permission.value = browserPush.getPermission();
    statusMessage.value = "Notifications enabled on this device.";
  } catch (error) {
    permission.value = browserPush.getPermission();
    errorMessage.value = error instanceof Error ? error.message : "Failed to enable notifications.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleDisablePush(): Promise<void> {
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const endpoint = await browserPush.unsubscribe();
    if (endpoint !== null) {
      await controller.removePushSubscription(endpoint);
    }
    activeSubscription.value = null;
    statusMessage.value = "Notifications turned off on this device.";
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to turn off notifications.";
  } finally {
    pushBusy.value = false;
  }
}

async function toggleEvent(eventType: NotificationEventType): Promise<void> {
  const exists = enabledEvents.value.includes(eventType);
  const next = exists
    ? enabledEvents.value.filter((item) => item !== eventType)
    : [...enabledEvents.value, eventType];
  enabledEvents.value = next;

  if (activeSubscription.value === null) {
    return;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  try {
    await controller.savePushSubscription({
      endpoint: activeSubscription.value.endpoint,
      p256dh: activeSubscription.value.p256dh,
      auth: activeSubscription.value.auth,
      enabledEvents: next,
    });
    statusMessage.value = "Notification preferences saved.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to update preferences.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleSendTestPush(): Promise<void> {
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const result = await controller.sendTestPush();
    statusMessage.value =
      result.sent > 0
        ? "Test notification sent to this device."
        : "No active notification device responded.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Test notification failed.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleSaveDiscreet(): Promise<void> {
  discreetBusy.value = true;
  errorMessage.value = null;
  discreetSavedMessage.value = null;
  try {
    const saved = await controller.saveDiscreetConfig({
      enabled: discreetEnabled.value,
      coverTitle: coverTitle.value,
      coverBody: coverBody.value,
    });
    discreetEnabled.value = saved.enabled;
    coverTitle.value = saved.coverTitle;
    coverBody.value = saved.coverBody;
    discreetSavedMessage.value = saved.enabled
      ? "Discreet lock screen saved for this device."
      : "Full notification preview restored for this device.";
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to save discreet settings.";
  } finally {
    discreetBusy.value = false;
  }
}

onMounted(() => {
  void loadState();
});
</script>

<template>
  <AppCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Bell class="h-4 w-4 text-accent" />
        <h2 class="text-sm font-semibold text-ink">Notifications</h2>
      </div>
      <span
        v-if="activeSubscription !== null"
        class="rounded-full bg-positive-soft px-2.5 py-0.5 text-xs font-medium text-positive"
      >
        Active
      </span>
      <span
        v-else-if="!pushConfig.configured"
        class="rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
      >
        Not Set Up
      </span>
      <span
        v-else-if="permission === 'denied'"
        class="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-medium text-danger"
      >
        Blocked
      </span>
      <span
        v-else
        class="rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
      >
        Off
      </span>
    </div>

    <p class="text-xs leading-relaxed text-ink-subtle">
      Notification text stays private and is unlocked only on your device.
    </p>

    <div v-if="loading" class="text-xs text-ink-subtle">Checking notifications...</div>

    <template v-else>
      <div class="flex flex-wrap gap-2">
        <AppButton
          v-if="activeSubscription === null"
          size="sm"
          :disabled="pushBusy || !pushSupported || !pushConfig.configured"
          @click="handleEnablePush"
        >
          <Bell class="mr-1.5 h-3.5 w-3.5" />
          {{ pushBusy ? "Enabling..." : "Enable Notifications" }}
        </AppButton>
        <template v-else>
          <AppButton size="sm" variant="secondary" :disabled="pushBusy" @click="handleSendTestPush">
            <Send class="mr-1.5 h-3.5 w-3.5" />
            Send Test Alert
          </AppButton>
          <AppButton size="sm" variant="ghost" :disabled="pushBusy" @click="handleDisablePush">
            <BellOff class="mr-1.5 h-3.5 w-3.5" />
            Turn Off
          </AppButton>
        </template>
      </div>

      <p v-if="!pushConfig.configured" class="text-xs text-ink-subtle">
        Push alerts are not enabled on this server yet. Discreet lock screen settings below still
        save on this device.
      </p>

      <div class="space-y-2 border-t border-border pt-3">
        <p class="text-xs font-medium text-ink">Notify Me On</p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="eventType in SUBSCRIBABLE_NOTIFICATION_EVENTS"
            :key="eventType"
            type="button"
            :disabled="pushBusy"
            :aria-pressed="enabledEvents.includes(eventType)"
            :class="[
              'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
              enabledEvents.includes(eventType)
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-subtle hover:text-ink',
            ]"
            @click="toggleEvent(eventType)"
          >
            {{ EVENT_LABELS[eventType] }}
          </button>
        </div>
      </div>

      <div class="space-y-3 border-t border-border pt-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <EyeOff class="h-4 w-4 text-warning" />
            <div>
              <p class="text-sm font-semibold text-ink">Discreet Lock Screen</p>
              <p class="text-xs text-ink-subtle">Applies only to this device</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Toggle Discreet Lock Screen"
            :aria-checked="discreetEnabled"
            :class="[
              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
              discreetEnabled ? 'bg-accent' : 'bg-border',
            ]"
            @click="discreetEnabled = !discreetEnabled"
          >
            <span
              :class="[
                'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                discreetEnabled ? 'translate-x-6' : 'translate-x-1',
              ]"
            />
          </button>
        </div>

        <div class="rounded-2xl border border-border bg-surface p-3">
          <div class="flex items-center gap-1.5 text-[11px] font-medium text-ink-subtle">
            <ShieldCheck class="h-3.5 w-3.5 text-positive" />
            <span>Lock-Screen Preview</span>
          </div>
          <p class="mt-1.5 text-sm font-semibold text-ink">{{ previewDisplay.title }}</p>
          <p class="mt-0.5 text-xs text-ink-muted">{{ previewDisplay.body }}</p>
        </div>

        <form class="space-y-2.5" @submit.prevent="handleSaveDiscreet">
          <AppInput
            id="discreet-cover-title"
            v-model="coverTitle"
            label="Cover Title"
            placeholder="Our Points"
            :maxlength="60"
            :disabled="discreetBusy"
          />
          <AppInput
            id="discreet-cover-body"
            v-model="coverBody"
            label="Cover Message"
            placeholder="New update available"
            :maxlength="140"
            :disabled="discreetBusy"
          />
          <AppButton type="submit" variant="secondary" size="sm" block :disabled="discreetBusy">
            {{ discreetBusy ? "Saving..." : "Save Discreet Settings" }}
          </AppButton>
        </form>
      </div>
    </template>

    <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
      {{ errorMessage }}
    </p>
    <p v-if="statusMessage !== null" class="text-xs text-positive">
      {{ statusMessage }}
    </p>
    <p v-if="discreetSavedMessage !== null" class="text-xs text-positive">
      {{ discreetSavedMessage }}
    </p>
  </AppCard>
</template>
