<script setup lang="ts">
import { Bell, BellOff, EyeOff, Moon, Send, ShieldCheck } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import type { HouseholdProfile } from "../../../shared/domain/household/household";
import {
  DEFAULT_DISCREET_CONFIG,
  resolveNotificationDisplay,
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  type NotificationEventType,
  type QuietHoursConfig,
} from "../../../shared/domain/notifications/notification-event";
import type {
  BrowserNotificationPermission,
  BrowserPushSubscriptionKeys,
  DecryptedJarSummaryItem,
  PushConfigDto,
} from "../../application/ports";
import { useApp } from "../stores/use-app";
import { jarDisplayLabel } from "./jar-display";
import AppButton from "./ui/AppButton.vue";
import AppInput from "./ui/AppInput.vue";

const DEFAULT_QUIET_START = "22:00";
const DEFAULT_QUIET_END = "07:00";

const EVENT_LABELS: Readonly<Record<NotificationEventType, string>> = {
  quest_submitted: "Task submitted",
  quest_approved: "Task approved",
  quest_rejected: "Task sent back",
  points_adjusted: "Bonus or deduction",
  reward_redeemed: "Reward redeemed",
  reward_fulfilled: "Reward delivered",
  role_swapped: "Role swap",
  test_push: "Test alert",
};

function minutesToTimeString(minutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.trunc(minutes)));
  const hours = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mins = String(clamped % 60).padStart(2, "0");
  return `${hours}:${mins}`;
}

function parseTimeStringToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (match === null) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

const props = defineProps<{
  profile: HouseholdProfile;
  jars?: readonly DecryptedJarSummaryItem[];
  offline?: boolean;
}>();

const { controller, browserPush } = useApp();

const pushConfig = ref<PushConfigDto>({ vapidPublicKey: null, configured: false });
const permission = ref<BrowserNotificationPermission>(browserPush.getPermission());
const activeSubscription = ref<BrowserPushSubscriptionKeys | null>(null);
const enabledEvents = ref<readonly NotificationEventType[]>([...SUBSCRIBABLE_NOTIFICATION_EVENTS]);
const mutedJarIds = ref<readonly string[]>([]);

const quietHoursEnabled = ref(false);
const quietStart = ref(DEFAULT_QUIET_START);
const quietEnd = ref(DEFAULT_QUIET_END);
const deviceTimezone = ref(controller.detectTimezone());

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
const availableJars = computed(() => props.jars ?? []);
const pushActionsDisabled = computed(() => pushBusy.value || props.offline);
const pushPrefsDisabled = computed(
  () => pushActionsDisabled.value || activeSubscription.value === null,
);
const showPerJarMute = computed(
  () =>
    activeSubscription.value !== null &&
    (availableJars.value.length >= 2 ||
      availableJars.value.some((j) => mutedJarIds.value.includes(j.jar.id))),
);

const previewDisplay = computed(() =>
  resolveNotificationDisplay({
    discreet: {
      enabled: discreetEnabled.value,
      coverTitle: coverTitle.value.trim() || DEFAULT_DISCREET_CONFIG.coverTitle,
      coverBody: coverBody.value.trim() || DEFAULT_DISCREET_CONFIG.coverBody,
    },
    decrypted: {
      title: `${props.profile.currencyEmoji} +25 ${props.profile.currencyName}`,
      body: "Morning tidying approved",
    },
  }),
);

function buildQuietHoursConfig(): QuietHoursConfig {
  if (!quietHoursEnabled.value) {
    return { quietStartMinutes: null, quietEndMinutes: null, timezone: null };
  }
  const startMinutes = parseTimeStringToMinutes(quietStart.value);
  const endMinutes = parseTimeStringToMinutes(quietEnd.value);
  if (startMinutes === null || endMinutes === null) {
    throw new Error("Enter valid start and end times for quiet hours.");
  }
  return {
    quietStartMinutes: startMinutes,
    quietEndMinutes: endMinutes,
    timezone: deviceTimezone.value,
  };
}

async function persistPushPreferences(
  nextEvents: readonly NotificationEventType[],
  successMessage: string,
): Promise<boolean> {
  if (activeSubscription.value === null) {
    return false;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  try {
    await controller.savePushSubscription({
      endpoint: activeSubscription.value.endpoint,
      p256dh: activeSubscription.value.p256dh,
      auth: activeSubscription.value.auth,
      enabledEvents: nextEvents,
      mutedJarIds: mutedJarIds.value,
      quietHours: buildQuietHoursConfig(),
    });
    statusMessage.value = successMessage;
    return true;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to update preferences.";
    return false;
  } finally {
    pushBusy.value = false;
  }
}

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

    const emptyMutedJarIds: readonly string[] = [];
    const prefs = await controller
      .getActivePushPreferences(browserSub?.endpoint ?? null)
      .catch(() => ({
        enabledEvents: [...SUBSCRIBABLE_NOTIFICATION_EVENTS],
        mutedJarIds: emptyMutedJarIds,
        quietHours: { quietStartMinutes: null, quietEndMinutes: null, timezone: null },
      }));
    enabledEvents.value = prefs.enabledEvents;
    mutedJarIds.value = prefs.mutedJarIds;

    if (prefs.quietHours.quietStartMinutes !== null && prefs.quietHours.quietEndMinutes !== null) {
      quietHoursEnabled.value = true;
      quietStart.value = minutesToTimeString(prefs.quietHours.quietStartMinutes);
      quietEnd.value = minutesToTimeString(prefs.quietHours.quietEndMinutes);
      deviceTimezone.value = prefs.quietHours.timezone ?? controller.detectTimezone();
    } else {
      quietHoursEnabled.value = false;
      quietStart.value = DEFAULT_QUIET_START;
      quietEnd.value = DEFAULT_QUIET_END;
      deviceTimezone.value = controller.detectTimezone();
    }
  } finally {
    loading.value = false;
  }
}

async function handleEnablePush(): Promise<void> {
  if (props.offline) {
    return;
  }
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
      mutedJarIds: mutedJarIds.value,
      quietHours: buildQuietHoursConfig(),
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
  if (props.offline) {
    return;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const currentEndpoint = activeSubscription.value?.endpoint ?? null;
    if (currentEndpoint !== null) {
      await controller.removePushSubscription(currentEndpoint);
    }
    const unsubscribedEndpoint = await browserPush.unsubscribe();
    if (unsubscribedEndpoint !== null && unsubscribedEndpoint !== currentEndpoint) {
      await controller.removePushSubscription(unsubscribedEndpoint);
    }
    activeSubscription.value = null;
    mutedJarIds.value = [];
    statusMessage.value = "Notifications turned off on this device.";
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to turn off notifications.";
  } finally {
    pushBusy.value = false;
  }
}

async function toggleEvent(eventType: NotificationEventType): Promise<void> {
  if (pushPrefsDisabled.value) {
    return;
  }
  const previous = enabledEvents.value;
  const exists = previous.includes(eventType);
  const next = exists ? previous.filter((item) => item !== eventType) : [...previous, eventType];
  enabledEvents.value = next;

  const ok = await persistPushPreferences(next, "Notification preferences saved.");
  if (!ok) {
    enabledEvents.value = previous;
  }
}

async function handleToggleJarMute(jarId: string): Promise<void> {
  if (activeSubscription.value === null || pushActionsDisabled.value) {
    return;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const nextMuted = await controller.toggleJarPushMute(jarId, activeSubscription.value.endpoint);
    mutedJarIds.value = nextMuted;
    statusMessage.value = nextMuted.includes(jarId)
      ? "Jar alerts muted on this device."
      : "Jar alerts unmuted on this device.";
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to update Jar alert settings.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleToggleQuietHours(): Promise<void> {
  if (pushPrefsDisabled.value) {
    return;
  }
  const previousEnabled = quietHoursEnabled.value;
  const nextEnabled = !previousEnabled;
  quietHoursEnabled.value = nextEnabled;
  if (nextEnabled) {
    if (parseTimeStringToMinutes(quietStart.value) === null) {
      quietStart.value = DEFAULT_QUIET_START;
    }
    if (parseTimeStringToMinutes(quietEnd.value) === null) {
      quietEnd.value = DEFAULT_QUIET_END;
    }
    deviceTimezone.value = controller.detectTimezone();
  }
  const ok = await persistPushPreferences(
    enabledEvents.value,
    nextEnabled ? "Quiet Hours saved for this device." : "Quiet Hours turned off for this device.",
  );
  if (!ok) {
    quietHoursEnabled.value = previousEnabled;
  }
}

async function handleQuietHoursTimeChange(): Promise<void> {
  if (!quietHoursEnabled.value || pushPrefsDisabled.value) {
    return;
  }
  await persistPushPreferences(enabledEvents.value, "Quiet Hours saved for this device.");
}

async function handleSendTestPush(): Promise<void> {
  if (pushActionsDisabled.value) {
    return;
  }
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

async function handleSaveDiscreet(): Promise<boolean> {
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
    return true;
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to save discreet settings.";
    return false;
  } finally {
    discreetBusy.value = false;
  }
}

async function handleToggleDiscreet(): Promise<void> {
  if (discreetBusy.value) {
    return;
  }
  const previous = discreetEnabled.value;
  discreetEnabled.value = !previous;
  const ok = await handleSaveDiscreet();
  if (!ok) {
    discreetEnabled.value = previous;
  }
}

onMounted(() => {
  void loadState();
});
</script>

<template>
  <div class="space-y-5">
    <div
      class="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-3.5 py-3"
    >
      <div class="flex items-center gap-2.5">
        <Bell class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        <div>
          <p class="text-xs font-semibold text-ink">Push alerts</p>
          <p class="text-[11px] text-ink-subtle">
            <template v-if="activeSubscription !== null">Active on this device</template>
            <template v-else-if="!pushConfig.configured"
              >Not configured on this server yet</template
            >
            <template v-else-if="permission === 'denied'">Blocked in browser settings</template>
            <template v-else>Turned off on this device</template>
          </p>
        </div>
      </div>
      <span
        v-if="activeSubscription !== null"
        class="rounded-full bg-positive-soft px-2.5 py-0.5 text-xs font-medium text-positive"
      >
        Active
      </span>
      <span
        v-else-if="permission === 'denied'"
        class="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-medium text-danger"
      >
        Blocked
      </span>
      <span
        v-else
        class="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
      >
        Off
      </span>
    </div>

    <div v-if="loading" class="text-xs text-ink-subtle">Checking notifications...</div>

    <template v-else>
      <div class="flex flex-wrap gap-2">
        <AppButton
          v-if="activeSubscription === null"
          size="sm"
          block
          :disabled="pushActionsDisabled || !pushSupported || !pushConfig.configured"
          @click="handleEnablePush"
        >
          <Bell class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {{ pushBusy ? "Enabling..." : "Enable notifications" }}
        </AppButton>
        <template v-else>
          <AppButton
            size="sm"
            variant="secondary"
            :disabled="pushActionsDisabled"
            @click="handleSendTestPush"
          >
            <Send class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Send test alert
          </AppButton>
          <AppButton
            size="sm"
            variant="ghost"
            :disabled="pushActionsDisabled"
            @click="handleDisablePush"
          >
            <BellOff class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Turn off
          </AppButton>
        </template>
      </div>

      <template v-if="activeSubscription !== null">
        <div class="space-y-2 border-t border-border pt-4">
          <p class="text-xs font-semibold text-ink">Notify me on</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="eventType in SUBSCRIBABLE_NOTIFICATION_EVENTS"
              :key="eventType"
              type="button"
              :disabled="pushPrefsDisabled"
              :aria-pressed="enabledEvents.includes(eventType)"
              :class="[
                'touch-manipulation rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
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

        <div
          v-if="showPerJarMute"
          data-testid="per-jar-mute-section"
          class="space-y-2.5 border-t border-border pt-4"
        >
          <div class="flex items-center gap-2">
            <BellOff class="h-4 w-4 text-accent" aria-hidden="true" />
            <div>
              <p class="text-xs font-semibold text-ink">Muted Jars</p>
              <p class="text-[11px] text-ink-subtle">
                Silence alerts from specific Jars on this device
              </p>
            </div>
          </div>
          <div class="space-y-2">
            <div
              v-for="item in availableJars"
              :key="item.jar.id"
              class="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-3 py-2"
            >
              <div class="min-w-0">
                <p class="truncate text-xs font-semibold text-ink">{{ jarDisplayLabel(item) }}</p>
                <p class="text-[11px] text-ink-subtle">
                  {{ mutedJarIds.includes(item.jar.id) ? "Alerts muted" : "Alerts active" }}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                :data-testid="`mute-jar-toggle-${item.jar.id}`"
                :aria-label="`Mute alerts for ${jarDisplayLabel(item)}`"
                :aria-checked="mutedJarIds.includes(item.jar.id)"
                :disabled="pushActionsDisabled"
                :class="[
                  'relative inline-flex h-6 w-11 shrink-0 touch-manipulation items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
                  mutedJarIds.includes(item.jar.id) ? 'bg-accent' : 'bg-border',
                ]"
                @click="handleToggleJarMute(item.jar.id)"
              >
                <span
                  :class="[
                    'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                    mutedJarIds.includes(item.jar.id) ? 'translate-x-6' : 'translate-x-1',
                  ]"
                />
              </button>
            </div>
          </div>
        </div>

        <div data-testid="quiet-hours-section" class="space-y-3 border-t border-border pt-4">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <Moon class="h-4 w-4 text-accent" aria-hidden="true" />
              <div>
                <p class="text-xs font-semibold text-ink">Quiet hours</p>
                <p class="text-[11px] text-ink-subtle">Pause alerts overnight on this device</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              data-testid="quiet-hours-toggle"
              aria-label="Toggle quiet hours"
              :aria-checked="quietHoursEnabled"
              :disabled="pushPrefsDisabled"
              :class="[
                'relative inline-flex h-6 w-11 shrink-0 touch-manipulation items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
                quietHoursEnabled ? 'bg-accent' : 'bg-border',
              ]"
              @click="handleToggleQuietHours"
            >
              <span
                :class="[
                  'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                  quietHoursEnabled ? 'translate-x-6' : 'translate-x-1',
                ]"
              />
            </button>
          </div>

          <div v-if="quietHoursEnabled" class="space-y-2.5">
            <div class="grid grid-cols-2 gap-2.5">
              <label for="quiet-hours-start" class="block space-y-1">
                <span class="block text-xs font-medium text-ink-muted">Start</span>
                <input
                  id="quiet-hours-start"
                  v-model="quietStart"
                  type="time"
                  data-testid="quiet-start-input"
                  :disabled="pushPrefsDisabled"
                  class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-base text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50 sm:text-sm"
                  @change="handleQuietHoursTimeChange"
                />
              </label>
              <label for="quiet-hours-end" class="block space-y-1">
                <span class="block text-xs font-medium text-ink-muted">End</span>
                <input
                  id="quiet-hours-end"
                  v-model="quietEnd"
                  type="time"
                  data-testid="quiet-end-input"
                  :disabled="pushPrefsDisabled"
                  class="w-full rounded-2xl border border-border bg-surface px-3 py-2 text-base text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50 sm:text-sm"
                  @change="handleQuietHoursTimeChange"
                />
              </label>
            </div>
            <p class="text-xs text-ink-subtle">
              Alerts are paused during these hours in {{ deviceTimezone }}.
            </p>
          </div>
        </div>
      </template>

      <div class="space-y-3 border-t border-border pt-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <EyeOff class="h-4 w-4 text-warning" aria-hidden="true" />
            <div>
              <p class="text-xs font-semibold text-ink">Discreet lock screen</p>
              <p class="text-[11px] text-ink-subtle">
                Hide names and task text on lock-screen alerts on this device
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            data-testid="discreet-mode-toggle"
            aria-label="Toggle discreet lock screen"
            :aria-checked="discreetEnabled"
            :disabled="discreetBusy"
            :class="[
              'relative inline-flex h-6 w-11 shrink-0 touch-manipulation items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50',
              discreetEnabled ? 'bg-accent' : 'bg-border',
            ]"
            @click="handleToggleDiscreet"
          >
            <span
              :class="[
                'inline-block h-4 w-4 rounded-full bg-white transition-transform',
                discreetEnabled ? 'translate-x-6' : 'translate-x-1',
              ]"
            />
          </button>
        </div>

        <template v-if="discreetEnabled">
          <div class="rounded-2xl border border-border bg-surface p-3">
            <div class="flex items-center gap-1.5 text-[11px] font-medium text-ink-subtle">
              <ShieldCheck class="h-3.5 w-3.5 text-positive" aria-hidden="true" />
              <span>Lock-screen preview</span>
            </div>
            <p class="mt-1.5 text-sm font-semibold text-ink">{{ previewDisplay.title }}</p>
            <p class="mt-0.5 text-xs text-ink-muted">{{ previewDisplay.body }}</p>
          </div>

          <form class="space-y-2.5" @submit.prevent="handleSaveDiscreet">
            <AppInput
              id="discreet-cover-title"
              v-model="coverTitle"
              label="Cover title"
              placeholder="Starjar"
              :maxlength="60"
              :disabled="discreetBusy"
            />
            <AppInput
              id="discreet-cover-body"
              v-model="coverBody"
              label="Cover message"
              placeholder="New update available"
              :maxlength="140"
              :disabled="discreetBusy"
            />
            <AppButton type="submit" variant="secondary" size="sm" block :disabled="discreetBusy">
              {{ discreetBusy ? "Saving..." : "Save discreet text" }}
            </AppButton>
          </form>
        </template>
      </div>
    </template>

    <p v-if="errorMessage !== null" role="alert" class="text-xs text-danger">
      {{ errorMessage }}
    </p>
    <p v-if="statusMessage !== null" role="status" aria-live="polite" class="text-xs text-positive">
      {{ statusMessage }}
    </p>
    <p
      v-if="discreetSavedMessage !== null"
      role="status"
      aria-live="polite"
      class="text-xs text-positive"
    >
      {{ discreetSavedMessage }}
    </p>
  </div>
</template>
