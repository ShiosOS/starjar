<script setup lang="ts">
import { Bell, BellOff, EyeOff, Send, ShieldCheck } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import type {
  BrowserNotificationPermission,
  BrowserPushPort,
  BrowserPushSubscriptionKeys,
  PushConfigDto,
} from "../../application/notifications/push-client-port";
import type { PushSessionService } from "../../application/notifications/push-session";
import type { HouseholdProfile } from "../../domain/household/household";
import {
  DEFAULT_DISCREET_CONFIG,
  resolveNotificationDisplay,
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  type NotificationEventType,
} from "../../domain/notifications/notification-event";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";
import AppInput from "./ui/AppInput.vue";

const EVENT_LABELS: Readonly<Record<NotificationEventType, string>> = {
  quest_submitted: "Quest submitted",
  quest_approved: "Quest approved",
  quest_rejected: "Quest sent back",
  points_adjusted: "Bonus / deduction",
  reward_redeemed: "Reward redeemed",
  reward_fulfilled: "Reward fulfilled",
  role_swapped: "Role swap",
  test_push: "Test push",
};

const props = defineProps<{
  profile: HouseholdProfile;
  rawKey: Uint8Array;
  pushService: PushSessionService;
  browserPush: BrowserPushPort;
}>();

const pushConfig = ref<PushConfigDto>({ vapidPublicKey: null, configured: false });
const permission = ref<BrowserNotificationPermission>(props.browserPush.getPermission());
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

const pushSupported = props.browserPush.isSupported();

const previewDisplay = computed(() =>
  resolveNotificationDisplay({
    discreet: {
      enabled: discreetEnabled.value,
      coverTitle: coverTitle.value.trim() || DEFAULT_DISCREET_CONFIG.coverTitle,
      coverBody: coverBody.value.trim() || DEFAULT_DISCREET_CONFIG.coverBody,
    },
    decrypted: {
      title: `${props.profile.currencyEmoji} +25 ${props.profile.currencyName}`,
      body: "Morning Coffee quest approved!",
    },
  }),
);

async function loadState(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const [cfg, discreet, browserSub] = await Promise.all([
      props.pushService.getConfig().catch(() => ({ vapidPublicKey: null, configured: false })),
      props.pushService.loadDiscreetConfig(),
      props.browserPush.getCurrentSubscription().catch(() => null),
    ]);
    pushConfig.value = cfg;
    discreetEnabled.value = discreet.enabled;
    coverTitle.value = discreet.coverTitle;
    coverBody.value = discreet.coverBody;
    activeSubscription.value = browserSub;
    permission.value = props.browserPush.getPermission();
    enabledEvents.value = await props.pushService
      .getActiveSubscriptionEvents(browserSub?.endpoint ?? null)
      .catch(() => [...SUBSCRIBABLE_NOTIFICATION_EVENTS]);
  } finally {
    loading.value = false;
  }
}

async function handleEnablePush(): Promise<void> {
  if (pushConfig.value.vapidPublicKey === null) {
    errorMessage.value = "VAPID keys are not configured on the server yet.";
    return;
  }
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const sub = await props.browserPush.subscribe(pushConfig.value.vapidPublicKey);
    await props.pushService.saveSubscription({
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      enabledEvents: enabledEvents.value,
    });
    activeSubscription.value = sub;
    permission.value = props.browserPush.getPermission();
    statusMessage.value = "Encrypted Web Push enabled on this device.";
  } catch (error) {
    permission.value = props.browserPush.getPermission();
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
    const endpoint = await props.browserPush.unsubscribe();
    if (endpoint !== null) {
      await props.pushService.removeSubscription(endpoint);
    }
    activeSubscription.value = null;
    statusMessage.value = "Push notifications disabled for this device.";
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "Failed to disable notifications.";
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
    await props.pushService.saveSubscription({
      endpoint: activeSubscription.value.endpoint,
      p256dh: activeSubscription.value.p256dh,
      auth: activeSubscription.value.auth,
      enabledEvents: next,
    });
    statusMessage.value = "Notification filter saved.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to update filter.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleSendTestPush(): Promise<void> {
  pushBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const result = await props.pushService.sendEncryptedEvent(props.rawKey, "test_push", {
      title: `${props.profile.currencyEmoji} Our Points Test`,
      body: "End-to-end encrypted push decrypted locally on your device.",
      url: "/",
    });
    statusMessage.value =
      result.sent > 0
        ? "Encrypted test push dispatched to this device."
        : "No active push endpoint responded (check VAPID configuration).";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Test push failed.";
  } finally {
    pushBusy.value = false;
  }
}

async function handleSaveDiscreet(): Promise<void> {
  discreetBusy.value = true;
  errorMessage.value = null;
  discreetSavedMessage.value = null;
  try {
    const saved = await props.pushService.saveDiscreetConfig({
      enabled: discreetEnabled.value,
      coverTitle: coverTitle.value,
      coverBody: coverBody.value,
    });
    discreetEnabled.value = saved.enabled;
    coverTitle.value = saved.coverTitle;
    coverBody.value = saved.coverBody;
    discreetSavedMessage.value = saved.enabled
      ? "Discreet Mode saved on this device."
      : "Full decrypted lock-screen preview restored on this device.";
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "Failed to save Discreet Mode.";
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
        <h2 class="text-sm font-semibold text-ink">Encrypted Notifications</h2>
      </div>
      <span
        v-if="activeSubscription !== null"
        class="bg-positive-soft rounded-full px-2.5 py-0.5 text-xs font-medium text-positive"
      >
        Active
      </span>
      <span
        v-else-if="!pushConfig.configured"
        class="rounded-full bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-subtle"
      >
        VAPID Unset
      </span>
      <span
        v-else-if="permission === 'denied'"
        class="bg-danger-soft rounded-full px-2.5 py-0.5 text-xs font-medium text-danger"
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
      Push payloads are AES-256-GCM encrypted before leaving your phone and decrypted locally by
      this device's Service Worker. Neither Cloudflare nor Apple/Google sees notification text.
    </p>

    <div v-if="loading" class="text-xs text-ink-subtle">Checking push subscription...</div>

    <template v-else>
      <div class="flex flex-wrap gap-2">
        <AppButton
          v-if="activeSubscription === null"
          size="sm"
          :disabled="pushBusy || !pushSupported || !pushConfig.configured"
          @click="handleEnablePush"
        >
          <Bell class="mr-1.5 h-3.5 w-3.5" />
          {{ pushBusy ? "Subscribing..." : "Enable Notifications" }}
        </AppButton>
        <template v-else>
          <AppButton size="sm" variant="secondary" :disabled="pushBusy" @click="handleSendTestPush">
            <Send class="mr-1.5 h-3.5 w-3.5" />
            Send Test Push
          </AppButton>
          <AppButton size="sm" variant="ghost" :disabled="pushBusy" @click="handleDisablePush">
            <BellOff class="mr-1.5 h-3.5 w-3.5" />
            Disable
          </AppButton>
        </template>
      </div>

      <p v-if="!pushConfig.configured" class="text-xs text-ink-subtle">
        Add <code class="font-mono">VAPID_PUBLIC_KEY</code>,
        <code class="font-mono">VAPID_PRIVATE_KEY</code>, and
        <code class="font-mono">VAPID_SUBJECT</code> secrets in Wrangler to enable live push
        delivery. Discreet Mode preferences below still save locally now.
      </p>

      <div class="space-y-2 border-t border-border pt-3">
        <p class="text-xs font-medium text-ink">Notify Me On (Filtered Server-Side)</p>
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
              <p class="text-sm font-semibold text-ink">Discreet Lock-Screen Mode</p>
              <p class="text-xs text-ink-subtle">Per-device only — does not change your partner</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Toggle Discreet Lock-Screen Mode"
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
            <span>Lock-Screen Preview ({{ discreetEnabled ? "Discreet" : "Decrypted" }})</span>
          </div>
          <p class="mt-1.5 text-sm font-semibold text-ink">{{ previewDisplay.title }}</p>
          <p class="mt-0.5 text-xs text-ink-muted">{{ previewDisplay.body }}</p>
        </div>

        <form class="space-y-2.5" @submit.prevent="handleSaveDiscreet">
          <AppInput
            id="discreet-cover-title"
            v-model="coverTitle"
            label="Cover Notification Title"
            placeholder="Our Points"
            :maxlength="60"
            :disabled="discreetBusy"
          />
          <AppInput
            id="discreet-cover-body"
            v-model="coverBody"
            label="Cover Notification Message"
            placeholder="New update available"
            :maxlength="140"
            :disabled="discreetBusy"
          />
          <AppButton type="submit" variant="secondary" size="sm" block :disabled="discreetBusy">
            {{ discreetBusy ? "Saving..." : "Save Discreet Preferences (This Device)" }}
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
