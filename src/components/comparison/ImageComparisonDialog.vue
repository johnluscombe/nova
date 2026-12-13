<template>
    <q-dialog
        :model-value="true"
        @update:model-value="!$event && $emit('close')">
        <q-card
            class="nova-dialog-card comparison-dialog"
            role="region"
            aria-label="Image comparison">
            <q-card-section class="comparison-header">
                <strong>Compare images</strong>
                <q-space />
                <q-btn
                    flat
                    dense
                    round
                    icon="close"
                    aria-label="Close comparison"
                    @click="$emit('close')" />
            </q-card-section>
            <div class="nova-dialog-body comparison-body">
                <div class="comparison-controls">
                    <q-select
                        v-model="leftId"
                        :options="options"
                        emit-value
                        map-options
                        outlined
                        dense
                        label="Left image" />
                    <q-btn
                        flat
                        dense
                        round
                        icon="swap_horiz"
                        aria-label="Swap comparison images"
                        @click="swap" />
                    <q-select
                        v-model="rightId"
                        :options="options"
                        emit-value
                        map-options
                        outlined
                        dense
                        label="Right image" />
                    <q-btn-toggle
                        v-model="mode"
                        no-caps
                        unelevated
                        toggle-color="primary"
                        :options="[
                            { label: 'Swipe', value: 'swipe' },
                            { label: 'Side by Side', value: 'side-by-side' }
                        ]"
                        aria-label="Comparison layout" />
                    <q-btn
                        flat
                        dense
                        no-caps
                        label="Fit"
                        icon="fit_screen"
                        @click="navigation = { ...DEFAULT_IMAGE_VIEW }" />
                </div>
                <ClassificationBanner
                    :marking="classification"
                    scope="Product" />
                <div
                    v-if="left && right"
                    class="comparison-stage"
                    :class="mode">
                    <div
                        class="comparison-layer comparison-right"
                        aria-label="Right comparison image">
                        <ImageSliceView
                            :key="right.id"
                            :image="right.image"
                            :preview-url="right.colorPreviewDataUrl"
                            :enabled="false"
                            :navigation="navigation"
                            @navigation="navigation = $event" />
                        <span class="comparison-name right-name">
                            {{ right.image.name }}
                        </span>
                    </div>
                    <div
                        class="comparison-layer comparison-left"
                        :style="
                            mode === 'swipe'
                                ? { clipPath: `inset(0 ${100 - divider}% 0 0)` }
                                : undefined
                        "
                        aria-label="Left comparison image">
                        <ImageSliceView
                            :key="left.id"
                            :image="left.image"
                            :preview-url="left.colorPreviewDataUrl"
                            :enabled="false"
                            :navigation="navigation"
                            @navigation="navigation = $event" />
                        <span class="comparison-name">
                            {{ left.image.name }}
                        </span>
                    </div>
                    <button
                        v-if="mode === 'swipe'"
                        type="button"
                        class="comparison-divider"
                        :style="{ left: `${divider}%` }"
                        role="slider"
                        aria-label="Drag comparison divider"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        :aria-valuenow="divider"
                        aria-orientation="horizontal"
                        @pointerdown="startDivider"
                        @pointermove="moveDivider"
                        @keydown="dividerKey"></button>
                </div>
                <div v-else class="comparison-empty">
                    Open at least two still images to compare.
                </div>
                <ClassificationBanner
                    :marking="classification"
                    scope="Product" />
                <div v-if="mode === 'swipe'" class="comparison-swipe-control">
                    <span>Left</span>
                    <q-slider
                        v-model="divider"
                        :min="0"
                        :max="100"
                        :step="1"
                        label
                        aria-label="Comparison divider" />
                    <span>Right</span>
                </div>
                <p class="comparison-hint">
                    Wheel to zoom; drag to pan. Views share relative image
                    coordinates; images are not geographically registered.
                </p>
            </div>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import ClassificationBanner from "@/components/classification/ClassificationBanner.vue";
import ImageSliceView from "@/components/image/ImageSliceView.vue";
import { DEFAULT_CLASSIFICATION_POLICY } from "@/types/classification";
import { DEFAULT_IMAGE_VIEW, type ImageLinkView } from "@/types/image-link";
import type { ImageWindow } from "@/types/image-window";
import { combinedProductClassification } from "@/utils/classification";

/** Compare live displayed previews without changing source windows or their saved navigation. */
const props = defineProps<{
    images: ImageWindow[];
    activeId?: number | undefined;
}>();

defineEmits<{ close: [] }>();

const leftId = ref(
    props.images.find(image => image.id === props.activeId)?.id ??
        props.images[0]?.id
);

const rightId = ref(
    props.images.find(image => image.id !== leftId.value && image.linked)?.id ??
        props.images.find(image => image.id !== leftId.value)?.id
);

const mode = ref<"swipe" | "side-by-side">("swipe");
const divider = ref(50);
const navigation = ref<ImageLinkView>({ ...DEFAULT_IMAGE_VIEW });

const options = computed(() =>
    props.images.map(image => ({
        label: `${image.image.name} (window ${image.id})`,
        value: image.id
    }))
);

const left = computed(() =>
    props.images.find(image => image.id === leftId.value)
);

const right = computed(() =>
    props.images.find(image => image.id === rightId.value)
);

const classification = computed(() =>
    combinedProductClassification(
        [left.value?.image, right.value?.image].filter(
            (image): image is ImageWindow["image"] => !!image
        ),
        window.classificationPolicy ?? DEFAULT_CLASSIFICATION_POLICY
    )
);

watch([leftId, rightId], ([left, right], [oldLeft, oldRight]) => {
    if (left === right) {
        if (left !== oldLeft) {
            rightId.value = oldLeft;
        } else {
            leftId.value = oldRight;
        }
    }
    navigation.value = { ...DEFAULT_IMAGE_VIEW };
});

/** Reverse image roles while retaining the current divider. */
function swap() {
    [leftId.value, rightId.value] = [rightId.value, leftId.value];
}

/**
 * Capture divider dragging so it remains responsive across both image layers.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function startDivider(event: PointerEvent) {
    if (event.button !== 0) {
        return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    moveDivider(event);
}

/**
 * Move the divider within the comparison viewport without panning either
 * image.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function moveDivider(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    if (!handle.hasPointerCapture(event.pointerId)) {
        return;
    }
    const bounds = handle.parentElement!.getBoundingClientRect();
    if (bounds.width) {
        divider.value = Math.round(
            Math.max(
                0,
                Math.min(
                    100,
                    ((event.clientX - bounds.left) / bounds.width) * 100
                )
            )
        );
    }
}

/**
 * Provide keyboard access to the on-image wipe handle.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function dividerKey(event: KeyboardEvent) {
    const step = event.shiftKey ? 10 : 1;
    const value = {
        ArrowLeft: divider.value - step,
        ArrowRight: divider.value + step,
        Home: 0,
        End: 100
    }[event.key];
    if (value === undefined) {
        return;
    }
    event.preventDefault();
    divider.value = Math.max(0, Math.min(100, value));
}
</script>

<style scoped>
.comparison-dialog {
    width: 1100px;
    max-width: 96vw;
    height: min(800px, calc(100dvh - var(--nova-titlebar-height) - 48px));
    display: flex;
    flex-direction: column;
    color: var(--nova-text);
    background: var(--nova-surface);
}

.comparison-body {
    display: flex;
    flex-direction: column;
}

.comparison-body > :not(.comparison-stage) {
    flex-shrink: 0;
}

.comparison-header,
.comparison-controls,
.comparison-swipe-control {
    display: flex;
    align-items: center;
    gap: 12px;
}

.comparison-controls {
    padding: 0 16px 12px;
    flex-wrap: wrap;
}

.comparison-controls :deep(.q-select) {
    flex: 1 1 200px;
}

.comparison-stage {
    position: relative;
    flex: 1;
    min-height: 100px;
    overflow: hidden;
    background: #111;
}

.comparison-layer {
    position: absolute;
    inset: 0;
    background: #111;
}

.side-by-side .comparison-left {
    right: 50%;
    border-right: 1px solid var(--nova-border);
}

.side-by-side .comparison-right {
    left: 50%;
}

.comparison-name {
    position: absolute;
    top: 8px;
    left: 8px;
    max-width: calc(100% - 16px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: #000b;
    color: white;
    padding: 4px 8px;
    pointer-events: none;
}

.swipe .right-name {
    left: auto;
    right: 8px;
}

.comparison-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 20px;
    transform: translateX(-50%);
    padding: 0;
    border: 0;
    background: transparent;
    cursor: ew-resize;
    touch-action: none;
}

.comparison-divider::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 9px;
    width: 2px;
    background: white;
    box-shadow: 0 0 3px black;
}

.comparison-divider:focus-visible {
    outline: 2px solid var(--nova-accent-text);
    outline-offset: -2px;
}

.comparison-swipe-control {
    padding: 8px 24px;
}

.comparison-hint,
.comparison-empty {
    padding: 8px 16px;
    margin: 0;
    color: var(--nova-muted);
    font-size: 12px;
}
</style>
