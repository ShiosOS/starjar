<script setup lang="ts">
import { Camera, X } from "@lucide/vue";
import { onMounted, onUnmounted, ref } from "vue";
import type { QrDecoderPort } from "../../application/ports";
import AppButton from "./ui/AppButton.vue";
import AppCard from "./ui/AppCard.vue";

const props = defineProps<{
  qrDecoder: QrDecoderPort;
}>();

const emit = defineEmits<{
  scanned: [payload: string];
  close: [];
}>();

const videoRef = ref<HTMLVideoElement | null>(null);
const cameraError = ref<string | null>(null);
const active = ref(false);

let stream: MediaStream | null = null;
let rafId: number | null = null;
let canvas: HTMLCanvasElement | null = null;

function stopCamera(): void {
  active.value = false;
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (stream !== null) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    stream = null;
  }
}

function isScanning(): boolean {
  return active.value;
}

function scheduleNextFrame(): void {
  if (!isScanning()) {
    return;
  }
  rafId = window.requestAnimationFrame(() => {
    void scanNextFrame();
  });
}

async function scanNextFrame(): Promise<void> {
  if (!isScanning()) {
    return;
  }
  const video = videoRef.value;
  if (video !== null && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    canvas ??= document.createElement("canvas");
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx !== null) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      try {
        const decoded = await props.qrDecoder.decodeRgbaFrame(
          imageData.data,
          imageData.width,
          imageData.height,
        );
        if (!isScanning()) {
          return;
        }
        if (decoded !== null) {
          stopCamera();
          emit("scanned", decoded);
          return;
        }
      } catch (_error) {
        cameraError.value =
          "QR scanner failed to load. You can paste the Recovery Key below instead.";
        stopCamera();
        return;
      }
    }
  }
  scheduleNextFrame();
}

async function startCamera(): Promise<void> {
  cameraError.value = null;
  try {
    stream = await window.navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    const video = videoRef.value;
    if (video === null) {
      stopCamera();
      return;
    }
    video.srcObject = stream;
    await video.play();
    active.value = true;
    scheduleNextFrame();
  } catch (_error) {
    cameraError.value =
      "Camera access is unavailable. You can paste the Recovery Key below instead.";
    stopCamera();
  }
}

onMounted(() => {
  void startCamera();
});

onUnmounted(() => {
  stopCamera();
});
</script>

<template>
  <AppCard class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Camera class="h-4 w-4 text-accent" />
        <h3 class="text-sm font-semibold text-ink">Scan Member's QR Code</h3>
      </div>
      <AppButton variant="ghost" size="sm" aria-label="Close camera scanner" @click="emit('close')">
        <X class="h-4 w-4" />
      </AppButton>
    </div>

    <p v-if="cameraError !== null" class="text-xs text-danger">{{ cameraError }}</p>

    <div v-else class="relative overflow-hidden rounded-2xl bg-surface">
      <video ref="videoRef" playsinline muted autoplay class="aspect-square w-full object-cover" />
    </div>
  </AppCard>
</template>
