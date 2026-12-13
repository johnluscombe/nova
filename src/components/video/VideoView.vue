<template>
    <div ref="container" class="video-view">
        <div class="fullscreen-markings">
            <ClassificationBanner
                :marking="classificationPolicy.application"
                scope="Application" />
            <ClassificationBanner :marking="productMarking" scope="Product" />
        </div>
        <div
            ref="stage"
            class="video-stage"
            tabindex="0"
            :data-zoom="view.zoom"
            @wheel="zoomWheel"
            @pointerdown="startPan"
            @pointermove="movePointer"
            @pointerup="pan = undefined"
            @pointercancel="pan = undefined"
            @lostpointercapture="pan = undefined"
            @pointerleave="
                pointer = undefined;
                sample = undefined;
            "
            @click="pinColor"
            @keydown="navigationKey">
            <video
                ref="player"
                :src="image.mediaUrl"
                :style="videoStyle"
                playsinline
                crossorigin="anonymous"
                preload="metadata"
                :loop="loop"
                :aria-label="`Video ${image.name}`"
                @loadedmetadata="loaded"
                @durationchange="loaded"
                @canplay="waiting = false"
                @waiting="waiting = true"
                @playing="
                    playing = true;
                    waiting = false;
                "
                @pause="
                    playing = false;
                    waiting = false;
                "
                @progress="timeChanged"
                @timeupdate="timeChanged"
                @seeked="timeChanged"
                @error="failed" />
            <div v-if="waiting && !error" class="video-loading" role="status">
                <q-spinner color="primary" size="32px" />
                <span>Loading video…</span>
            </div>
            <div v-if="error" class="video-error" role="alert">
                <span>{{ error }}</span>
                <q-btn flat dense no-caps label="Retry" @click="retry" />
                <q-btn
                    flat
                    dense
                    round
                    icon="close"
                    aria-label="Dismiss video error"
                    @click="error = ''" />
            </div>
            <div
                v-if="inspect && (pinned || sample)"
                class="video-color"
                role="status">
                <span
                    class="swatch"
                    :style="{ background: (pinned || sample)!.hex }"></span>
                <strong>{{ (pinned || sample)!.hex }}</strong>
                <span>RGBA {{ (pinned || sample)!.rgba.join(", ") }}</span>
                <button type="button" @click.stop="copyColor">
                    {{ copied ? "Copied" : "Copy HEX" }}
                </button>
                <span>
                    {{
                        pinned
                            ? "Color pinned · click frame to resume"
                            : "Click frame to pin color"
                    }}
                </span>
            </div>
            <span
                class="video-zoom"
                :class="{ faded: !showZoom }"
                aria-label="Zoom level">
                {{ Number((view.zoom * 100).toFixed(1)) }}%
            </span>
        </div>
        <div class="fullscreen-markings">
            <ClassificationBanner :marking="productMarking" scope="Product" />
        </div>
        <div class="video-controls" role="group" aria-label="Playback">
            <div class="video-transport">
                <q-btn
                    flat
                    dense
                    round
                    :icon="playing ? 'pause' : 'play_arrow'"
                    :aria-label="playing ? 'Pause video' : 'Play video'"
                    :disable="!ready || !!error"
                    @click="togglePlay" />
                <span class="video-time">{{ timeLabel(time) }}</span>
                <q-slider
                    :model-value="time"
                    :min="0"
                    :max="Math.max(duration, 1)"
                    :step="0.01"
                    :disable="!ready || !duration"
                    aria-label="Video position"
                    @update:model-value="seek" />
                <span class="video-time">{{ timeLabel(duration) }}</span>
            </div>
            <span class="video-control-divider" aria-hidden="true"></span>
            <div class="video-audio" role="group" aria-label="Volume">
                <q-btn
                    flat
                    dense
                    round
                    :icon="muted || !volume ? 'volume_off' : 'volume_up'"
                    :aria-label="muted ? 'Unmute video' : 'Mute video'"
                    @click="toggleMute" />
                <q-slider
                    v-model="volume"
                    class="video-volume"
                    :min="0"
                    :max="1"
                    :step="0.01"
                    aria-label="Video volume"
                    @update:model-value="setVolume" />
            </div>
            <span class="video-control-divider" aria-hidden="true"></span>
            <template v-if="!compactControls">
                <VideoPlaybackOptions
                    :speed="speed ?? 1"
                    :loop="!!loop"
                    :disabled="!ready || !!error"
                    @speed="$emit('speed', $event)"
                    @loop="$emit('loop', $event)"
                    @fullscreen="fullscreen" />
            </template>
            <q-btn
                v-else
                flat
                dense
                round
                icon="more_vert"
                aria-label="More playback options"
                title="More playback options">
                <q-menu>
                    <VideoPlaybackOptions
                        :speed="speed ?? 1"
                        :loop="!!loop"
                        :disabled="!ready || !!error"
                        @speed="$emit('speed', $event)"
                        @loop="$emit('loop', $event)"
                        @fullscreen="fullscreen"
                        compact />
                </q-menu>
            </q-btn>
        </div>
        <div class="fullscreen-markings">
            <ClassificationBanner
                :marking="classificationPolicy.application"
                scope="Application" />
        </div>
    </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import VideoPlaybackOptions from "./VideoPlaybackOptions.vue";
import ClassificationBanner from "@/components/classification/ClassificationBanner.vue";
import {
    MIN_IMAGE_ZOOM,
    MAX_IMAGE_ZOOM,
    ZOOM_STEP_FACTOR,
    MAX_ZOOM_WHEEL_DELTA,
    WHEEL_ZOOM_SENSITIVITY,
    KEYBOARD_PAN_FRACTION,
    ZOOM_STATUS_DURATION_MS
} from "@/constants/image-view";
import { DEFAULT_CLASSIFICATION_POLICY } from "@/types/classification";
import type { ImageInfo } from "@/types/image";
import { DEFAULT_IMAGE_VIEW, type ImageLinkView } from "@/types/image-link";
import {
    defaultVideoAppearance,
    videoFilter,
    videoSourcePoint,
    type VideoAppearance
} from "@/types/video-view";
import { productClassification } from "@/utils/classification";

const props = defineProps<{
    image: ImageInfo;
    minimized?: boolean;
    speed?: number;
    loop?: boolean;
    inspect?: boolean;
    navigation?: ImageLinkView | undefined;
    appearance?: VideoAppearance | undefined;
}>();

const emit = defineEmits<{
    metadata: [
        value: { width: number; height: number; duration: number | null }
    ];
    navigation: [value: ImageLinkView];
    ready: [value: boolean];
    speed: [value: number];
    loop: [value: boolean];
}>();

const classificationPolicy =
    window.classificationPolicy ?? DEFAULT_CLASSIFICATION_POLICY;

const player = ref<HTMLVideoElement>();
const stage = ref<HTMLDivElement>();
const container = ref<HTMLDivElement>();

const waiting = ref(true),
    error = ref("");

const ready = ref(false),
    playing = ref(false);

const time = ref(0),
    duration = ref(0),
    volume = ref(1),
    muted = ref(false);

const width = ref(0),
    height = ref(0),
    sourceWidth = ref(0),
    sourceHeight = ref(0);

const showZoom = ref((props.navigation?.zoom ?? 1) !== 1);
let zoomTimer: ReturnType<typeof setTimeout> | undefined;
let observer: ResizeObserver | undefined;
let pointer: { clientX: number; clientY: number } | undefined;

let pan:
    | {
          id: number;
          x: number;
          y: number;
          view: ImageLinkView;
          width: number;
          height: number;
      }
    | undefined;

const sample = ref<{ hex: string; rgba: number[] }>();
const pinned = ref<{ hex: string; rgba: number[] }>();
const copied = ref(false);

const productMarking = computed(() =>
    productClassification(props.image, classificationPolicy)
);

const compactControls = computed(() => width.value < 460);
const view = computed(() => props.navigation ?? DEFAULT_IMAGE_VIEW);
const appearance = computed(() => props.appearance ?? defaultVideoAppearance());

const rect = computed(() => {
    const turn = appearance.value.rotation % 180 !== 0;
    const w = turn ? sourceHeight.value : sourceWidth.value,
        h = turn ? sourceWidth.value : sourceHeight.value;
    const fit = w && h ? Math.min(width.value / w, height.value / h) : 0;
    return {
        left: width.value / 2 - view.value.x * w * fit * view.value.zoom,
        top: height.value / 2 - view.value.y * h * fit * view.value.zoom,
        width: w * fit * view.value.zoom,
        height: h * fit * view.value.zoom,
        scale: fit * view.value.zoom
    };
});

const videoStyle = computed(() => ({
    width: `${sourceWidth.value * rect.value.scale}px`,
    height: `${sourceHeight.value * rect.value.scale}px`,
    left: `${rect.value.left + rect.value.width / 2}px`,
    top: `${rect.value.top + rect.value.height / 2}px`,
    transform: `translate(-50%, -50%) rotate(${appearance.value.rotation}deg) scale(${appearance.value.flipX ? -1 : 1}, ${appearance.value.flipY ? -1 : 1})`,
    filter: videoFilter(appearance.value)
}));

watch(() => props.speed, setSpeed);

watch(
    () => props.minimized,
    value => {
        if (value) {
            player.value?.pause();
        }
    }
);

watch(
    () => props.inspect,
    () => {
        sample.value = undefined;
        pinned.value = undefined;
    }
);

watch(
    () => props.appearance,
    () => {
        pinned.value = undefined;
        readColor();
    }
);

watch(
    () => view.value.zoom,
    () => {
        clearTimeout(zoomTimer);
        showZoom.value = true;
        if (view.value.zoom === 1) {
            zoomTimer = setTimeout(() => {
                showZoom.value = false;
            }, ZOOM_STATUS_DURATION_MS);
        }
        readColor();
    }
);

watch(() => props.navigation, readColor);

/** Publish actual source dimensions and finite duration, retaining the source stream. */
function loaded() {
    const video = player.value;
    if (!video || video.readyState < 1) {
        return;
    }
    sourceWidth.value = video.videoWidth;
    sourceHeight.value = video.videoHeight;
    duration.value = Number.isFinite(video.duration) ? video.duration : 0;
    if (!video.videoWidth || !video.videoHeight) {
        error.value = "This file has no supported video track.";
        waiting.value = false;
        return;
    }
    emit("metadata", {
        width: video.videoWidth,
        height: video.videoHeight,
        duration: duration.value || null
    });
    ready.value = true;
    emit("ready", true);
    setSpeed();
}

/** Apply ribbon playback rate without altering the current position. */
function setSpeed() {
    if (player.value) {
        player.value.playbackRate = props.speed ?? 1;
    }
}

/** Toggle playback while reporting media errors in the current window. */
async function togglePlay() {
    try {
        if (player.value?.paused) {
            await player.value.play();
        } else {
            player.value?.pause();
        }
    } catch {
        failed();
    }
}

/**
 * Seek using the source timeline.
 *
 * @param value - Untrusted or current value to validate or transform.
 */
function seek(value: number | null) {
    if (player.value && value !== null) {
        player.value.currentTime = value;
    }
}

/** Refresh the visible time and a live, unpinned color sample. */
function timeChanged() {
    if (!duration.value && player.value?.buffered.length) {
        duration.value = player.value.buffered.end(
            player.value.buffered.length - 1
        );
    }
    time.value = player.value?.currentTime ?? 0;
    readColor();
}

/**
 * Format a source timestamp without dropping hours for long movies.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Formatted a source timestamp without dropping hours for long
 * movies.
 */
function timeLabel(value: number) {
    const seconds = Math.floor(value),
        minutes = Math.floor(seconds / 60),
        hours = Math.floor(minutes / 60);
    return `${hours ? hours + ":" + String(minutes % 60).padStart(2, "0") : minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Apply the independent per-window volume control. */
function setVolume() {
    if (player.value) {
        player.value.volume = volume.value;
        player.value.muted = false;
        muted.value = false;
    }
}

/** Toggle mute without forgetting the selected volume. */
function toggleMute() {
    muted.value = !muted.value;
    if (player.value) {
        player.value.muted = muted.value;
    }
}

/** Fullscreen the complete transformed player and its controls. */
async function fullscreen() {
    if (document.fullscreenElement) {
        await document.exitFullscreen();
    } else {
        await container.value?.requestFullscreen();
    }
}

/**
 * Bound navigation to the same fit-relative range used by image windows.
 *
 * @param x - Horizontal position in the operation’s coordinate system.
 * @param y - Vertical position in the operation’s coordinate system.
 * @param zoom - Fit-relative zoom factor; one fits the source to the viewport.
 */
function navigate(x: number, y: number, zoom: number) {
    zoom = Math.max(MIN_IMAGE_ZOOM, Math.min(MAX_IMAGE_ZOOM, zoom));

    emit(
        "navigation",
        zoom === 1
            ? { ...DEFAULT_IMAGE_VIEW }
            : {
                  x: Math.max(0, Math.min(1, x)),
                  y: Math.max(0, Math.min(1, y)),
                  zoom
              }
    );
}

/**
 * Keep wheel zoom anchored underneath the pointer.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function zoomWheel(event: WheelEvent) {
    if (!ready.value || !rect.value.width) {
        return;
    }
    event.preventDefault();
    const bounds = stage.value!.getBoundingClientRect();
    const x = event.clientX - bounds.left,
        y = event.clientY - bounds.top;
    const zoom = Math.max(
        MIN_IMAGE_ZOOM,
        Math.min(
            MAX_IMAGE_ZOOM,
            view.value.zoom *
                Math.exp(
                    -Math.max(
                        -MAX_ZOOM_WHEEL_DELTA,
                        Math.min(MAX_ZOOM_WHEEL_DELTA, event.deltaY)
                    ) * WHEEL_ZOOM_SENSITIVITY
                )
        )
    );
    navigate(
        (x - rect.value.left) / rect.value.width -
            (x - width.value / 2) /
                ((rect.value.width * zoom) / view.value.zoom),
        (y - rect.value.top) / rect.value.height -
            (y - height.value / 2) /
                ((rect.value.height * zoom) / view.value.zoom),
        zoom
    );
}

/**
 * Pan only the displayed movie; the eyedropper uses click to pin instead.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function startPan(event: PointerEvent) {
    if (!ready.value || props.inspect || event.button !== 0) {
        return;
    }
    event.preventDefault();
    stage.value?.focus({ preventScroll: true });
    stage.value?.setPointerCapture(event.pointerId);
    pan = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        view: { ...view.value },
        width: rect.value.width,
        height: rect.value.height
    };
}

/**
 * Track the pointer and convert pan displacement into normalized image
 * position.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function movePointer(event: PointerEvent) {
    pointer = { clientX: event.clientX, clientY: event.clientY };
    if (pan && pan.id === event.pointerId) {
        navigate(
            pan.view.x - (event.clientX - pan.x) / pan.width,
            pan.view.y - (event.clientY - pan.y) / pan.height,
            pan.view.zoom
        );
    }
    readColor();
}

/**
 * Match image keyboard navigation while leaving player shortcuts separate.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function navigationKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }
    if (["+", "="].includes(event.key)) {
        navigate(
            view.value.x,
            view.value.y,
            view.value.zoom * ZOOM_STEP_FACTOR
        );
    } else if (event.key === "-") {
        navigate(
            view.value.x,
            view.value.y,
            view.value.zoom / ZOOM_STEP_FACTOR
        );
    } else if (["0", "Home"].includes(event.key)) {
        emit("navigation", { ...DEFAULT_IMAGE_VIEW });
    } else if (event.key === " ") {
        void togglePlay();
    } else if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
        navigate(
            view.value.x +
                (event.key === "ArrowLeft"
                    ? -KEYBOARD_PAN_FRACTION
                    : event.key === "ArrowRight"
                      ? KEYBOARD_PAN_FRACTION
                      : 0),
            view.value.y +
                (event.key === "ArrowUp"
                    ? -KEYBOARD_PAN_FRACTION
                    : event.key === "ArrowDown"
                      ? KEYBOARD_PAN_FRACTION
                      : 0),
            view.value.zoom
        );
    } else {
        return;
    }
    event.preventDefault();
}

/** Sample the filtered source pixel under the displayed rotation, reflection, pan and zoom. */
function readColor() {
    if (
        !props.inspect ||
        !ready.value ||
        !pointer ||
        pinned.value ||
        !rect.value.width
    ) {
        return;
    }
    const bounds = stage.value!.getBoundingClientRect();
    const x =
            (pointer.clientX - bounds.left - rect.value.left) /
            rect.value.width,
        y = (pointer.clientY - bounds.top - rect.value.top) / rect.value.height;
    if (x < 0 || y < 0 || x >= 1 || y >= 1) {
        sample.value = undefined;
        return;
    }
    const point = videoSourcePoint(x, y, appearance.value);
    try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.filter = videoFilter(appearance.value);
        context.drawImage(
            player.value!,
            Math.max(
                0,
                Math.min(
                    sourceWidth.value - 1,
                    Math.floor(point.x * sourceWidth.value)
                )
            ),
            Math.max(
                0,
                Math.min(
                    sourceHeight.value - 1,
                    Math.floor(point.y * sourceHeight.value)
                )
            ),
            1,
            1,
            0,
            0,
            1,
            1
        );
        const rgba = [...context.getImageData(0, 0, 1, 1).data];
        sample.value = {
            rgba,
            hex:
                "#" +
                rgba
                    .slice(0, 3)
                    .map(n => n.toString(16).padStart(2, "0"))
                    .join("")
                    .toUpperCase()
        };
    } catch {
        sample.value = undefined;
    }
}

/**
 * Freeze a displayed color while the user moves to Copy HEX.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function pinColor(event: MouseEvent) {
    if (!props.inspect) {
        return;
    }
    if (pinned.value) {
        pinned.value = undefined;
    } else {
        pointer = event;
        readColor();
        pinned.value = sample.value;
    }
    copied.value = false;
}

/** Copy the pinned or live RGB color. */
async function copyColor() {
    const color = pinned.value ?? sample.value;
    if (color) {
        await navigator.clipboard.writeText(color.hex);
        copied.value = true;
    }
}

/**
 * Capture the full current frame, optionally applying display transforms and
 * filters, excluding zoom.
 *
 * @param adjusted - Adjusted used by capture frame.
 * @returns Captured the full current frame, optionally applying display
 * transforms and filters, excluding zoom.
 */
function captureFrame(adjusted = true) {
    const video = player.value;
    if (!video || video.readyState < 2) {
        throw new Error("Wait for a decoded video frame.");
    }
    video.pause();

    let appearanceValue;

    if (adjusted) {
        appearanceValue = appearance.value;
    } else {
        appearanceValue = defaultVideoAppearance();
    }
    const turned = appearanceValue.rotation % 180 !== 0;
    const canvas = document.createElement("canvas");
    canvas.width = turned ? video.videoHeight : video.videoWidth;
    canvas.height = turned ? video.videoWidth : video.videoHeight;
    if (
        canvas.width * canvas.height > 64_000_000 ||
        Math.max(canvas.width, canvas.height) > 16384
    ) {
        throw new Error("This frame exceeds the supported image size.");
    }
    const context = canvas.getContext("2d")!;
    context.filter = videoFilter(appearanceValue);
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((appearanceValue.rotation * Math.PI) / 180);
    context.scale(
        appearanceValue.flipX ? -1 : 1,
        appearanceValue.flipY ? -1 : 1
    );
    context.drawImage(video, -video.videoWidth / 2, -video.videoHeight / 2);
    return { png: canvas.toDataURL("image/png"), time: video.currentTime };
}

/** Report unreadable sources and codec failures within the player. */
function failed() {
    waiting.value = false;
    ready.value = false;
    emit("ready", false);

    error.value =
        player.value?.error?.code === 2
            ? "Unable to read the video. Check that the source file is still available."
            : "This video could not be decoded. Its codec may not be supported; try an H.264 MP4 or VP8/VP9 WebM file.";
}

/** Reload the authorized stream after a playback error. */
function retry() {
    error.value = "";
    waiting.value = true;
    player.value?.load();
}

onMounted(() => {
    observer = new ResizeObserver(entries => {
        const size = entries[0]?.contentRect;
        if (size) {
            width.value = size.width;
            height.value = size.height;
        }
    });
    if (stage.value) {
        observer.observe(stage.value);
    }
});

onBeforeUnmount(() => {
    observer?.disconnect();
    clearTimeout(zoomTimer);
    player.value?.pause();
    player.value?.removeAttribute("src");
    player.value?.load();
});

defineExpose({ captureFrame });
</script>
<style scoped>
.fullscreen-markings {
    display: none;
}

.video-view:fullscreen > .fullscreen-markings {
    display: block;
    flex-shrink: 0;
}

.video-view {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: #101216;
}

.video-stage {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

video {
    position: absolute;
    max-width: none;
    object-fit: fill;
    transform-origin: center;
    pointer-events: none;
}

.video-controls {
    color: var(--nova-text);
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
    padding: 4px 8px;
    background: var(--nova-surface);
}

.video-transport {
    display: flex;
    align-items: center;
    gap: 4px;
}

.video-transport {
    flex: 1 1 180px;
    min-width: 0;
}

.video-audio {
    display: flex;
    align-items: center;
    flex: 0 0 auto;
    gap: 2px;
    padding-right: 6px;
}

.video-audio :deep(.video-volume) {
    width: 64px;
    min-width: 64px;
    color: var(--nova-accent-text);
}

.video-control-divider {
    flex: 0 0 1px;
    height: 24px;
    background: var(--nova-border);
}

.video-controls :deep(.q-btn) {
    color: var(--nova-text);
}

.video-transport :deep(.q-slider) {
    color: var(--nova-accent-text) !important;
    flex: 1;
    min-width: 30px;
    margin-inline: 10px;
}

.video-time {
    flex-shrink: 0;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.video-loading {
    position: absolute;
    top: 40%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    gap: 10px;
    color: white;
    pointer-events: none;
}

.video-error {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    padding: 8px;
    background: #422424ed;
    color: white;
    display: flex;
    gap: 8px;
    align-items: center;
}

.video-error span {
    flex: 1;
}

.video-color {
    position: absolute;
    top: 8px;
    left: 8px;
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 6px;
    padding: 6px;
    background: #162330ed;
    color: white;
    font-size: 11px;
    pointer-events: none;
}

.video-color button {
    pointer-events: auto;
}

.swatch {
    display: inline-block;
    width: 20px;
    height: 20px;
    border: 1px solid white;
}

.video-zoom {
    color: var(--nova-text);
    position: absolute;
    bottom: 6px;
    right: 8px;
    background: var(--nova-surface);
    padding: 3px 6px;
    font-size: 11px;
    pointer-events: none;
    transition: opacity 300ms;
}

.video-zoom.faded {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .video-zoom {
        transition: none;
    }
}
</style>
