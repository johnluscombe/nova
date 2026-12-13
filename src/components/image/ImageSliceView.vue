<template>
    <div class="slice-image" :class="{ enabled, 'axes-enabled': axes }">
        <ImageAxes
            v-if="axes"
            :axes="imageAxes"
            :options="image.axisOptions"
            :selection="image.axisSelection"
            @select="emit('axisSelect', $event)"
            :width="sourceWidth"
            :height="sourceHeight"
            :rect="rect" />
        <button
            v-if="enabled"
            type="button"
            class="slice-strip slice-strip-left"
            :aria-label="`Horizontal slice selector for ${image.name}`"
            title="Move to preview a horizontal slice; click to open its graph"
            @pointermove="preview($event, 'horizontal')"
            @pointerleave="selection = undefined"
            @focus="center('horizontal')"
            @blur="selection = undefined"
            @click="choose($event, 'horizontal')"
            @keydown="keyboard($event, 'horizontal')">
            <span
                class="strip-range"
                :style="{
                    top: `${rect.top}px`,
                    height: `${rect.height}px`
                }"></span>
            <span class="strip-label">
                {{ image.axes?.row.label ?? "Row" }}
            </span>
        </button>
        <div
            ref="viewport"
            class="slice-viewport"
            :class="{
                inspecting: inspect || drawing || cropping,
                eyedropper: inspect && standardImage
            }"
            tabindex="0"
            :data-zoom="view.zoom"
            @wheel="zoomWheel"
            @lostpointercapture="pan = undefined"
            @pointerdown="
                startPan($event);
                cropOverlay?.startCrop($event);
            "
            @pointerup="
                pan = undefined;
                cropOverlay?.endCrop($event);
            "
            @pointercancel="
                pan = undefined;
                cropOverlay?.cancelCropDrag();
            "
            @click="
                pinColor($event);
                regionOverlay?.polygonClick($event);
            "
            @dblclick.prevent="regionOverlay?.finishPolygon()"
            @keydown="
                navigationKey($event);
                cropOverlay?.cropKeyboard($event);
                regionOverlay?.polygonKeyboard($event);
            "
            @pointermove="
                movePan($event);
                hoverLink($event);
                cropOverlay?.moveCrop($event);
                regionOverlay?.movePointer($event);
                inspectPixel($event);
            "
            @pointerleave="
                linkPointer = undefined;
                emit('linkCursor', undefined);
                leavePixel();
                regionOverlay?.leavePointer();
            ">
            <img
                :style="{
                    position: 'absolute',
                    left: rect.left + 'px',
                    top: rect.top + 'px',
                    width: rect.width + 'px',
                    height: rect.height + 'px'
                }"
                :src="previewUrl ?? image.previewDataUrl"
                :alt="image.name"
                draggable="false"
                @load="loaded" />
            <div
                v-if="linked && linkedCursor"
                class="linked-crosshair"
                aria-label="Linked image cursor"
                :style="{
                    left: rect.left + linkedCursor.x * rect.width + 'px',
                    top: rect.top + linkedCursor.y * rect.height + 'px'
                }"></div>
            <ImageMeasurementOverlay
                v-if="measurement"
                :tool="measurement"
                :axes="image.axes"
                :source-width="sourceWidth"
                :source-height="sourceHeight"
                :rect="rect"
                :point-at="imagePoint"
                @close="$emit('closeMeasurement')" />
            <ImageCropOverlay
                ref="cropOverlay"
                :cropping="!!cropping"
                :source-width="sourceWidth"
                :source-height="sourceHeight"
                :rect="rect"
                :viewport="viewport"
                :point-at="imagePoint"
                @crop="$emit('crop', $event)"
                @cancel-crop="$emit('cancelCrop')" />
            <ImageRegionOverlay
                ref="regionOverlay"
                :drawing="!!drawing"
                :auto-focus="focusDrawing"
                :preview="polygonPreview"
                @preview="$emit('polygonPreview', $event)"
                :polygon="polygon"
                :source-width="sourceWidth"
                :source-height="sourceHeight"
                :rect="rect"
                :viewport="viewport"
                :point-at="imagePoint"
                @region="$emit('region', $event)"
                @cancel-region="$emit('cancelRegion')"
                @drawing-change="leavePixel" />
            <div
                v-if="
                    displayedSelection && (enabled || (linked && linkedSlice))
                "
                class="slice-line"
                :style="lineStyle"></div>
            <span
                v-if="
                    displayedSelection && (enabled || (linked && linkedSlice))
                "
                class="slice-index"
                aria-live="polite">
                {{
                    image.axes
                        ? slicePosition(
                              image,
                              displayedSelection.orientation,
                              displayedSelection.index
                          )
                        : `${displayedSelection.orientation === "horizontal" ? "Row" : "Column"} ${displayedSelection.index}`
                }}
            </span>
            <div
                v-if="inspect && (pixelPosition || pinnedColor)"
                class="pixel-readout"
                role="status"
                aria-live="polite">
                <template v-if="standardImage">
                    <div v-if="sampledColor" class="eyedropper-color">
                        <span
                            class="eyedropper-swatch"
                            :style="{
                                background: `rgba(${sampledColor.rgba[0]}, ${sampledColor.rgba[1]}, ${sampledColor.rgba[2]}, ${sampledColor.rgba[3]! / 255})`
                            }"></span>
                        <strong>{{ sampledColor.hex }}</strong>
                        <span>RGBA {{ sampledColor.rgba.join(", ") }}</span>
                        <button type="button" @click.stop="copyColor">
                            {{ copiedColor ? "Copied" : "Copy HEX" }}
                        </button>
                    </div>
                    <div v-else>{{ pixelError || "Sampling color…" }}</div>
                    <div>
                        {{
                            pinnedColor
                                ? "Color pinned · click image to resume"
                                : "Click image to pin color"
                        }}
                    </div>
                </template>
                <template v-else>
                    <div v-if="pixelPosition">
                        Row {{ pixelPosition.row }} · Column
                        {{ pixelPosition.column }} (zero-based)
                    </div>
                    <div
                        v-if="
                            axes &&
                            image.axes &&
                            pixelPosition &&
                            !pixelData?.coordinates?.length
                        ">
                        {{ imageAxes.row.label }}:
                        {{
                            coordinate(
                                axisCoordinate(imageAxes.row, pixelPosition.row)
                            )
                        }}
                        {{ imageAxes.row.unit }} · {{ imageAxes.column.label }}:
                        {{
                            coordinate(
                                axisCoordinate(
                                    imageAxes.column,
                                    pixelPosition.column
                                )
                            )
                        }}
                        {{ imageAxes.column.unit }}
                    </div>
                    <div
                        v-for="(item, index) in displayedCoordinates"
                        :key="index">
                        {{ item.label }}: {{ coordinate(item.value) }}
                        {{ item.unit }}
                    </div>
                    <div v-if="pixelError">{{ pixelError }}</div>
                    <div v-else-if="pixelData">
                        {{ pixelData.valueLabel }}:
                        {{
                            pixelData.value === null
                                ? "Not available"
                                : Number(pixelData.value.toPrecision(7))
                        }}
                    </div>
                    <div v-else>Reading pixel…</div>
                </template>
            </div>
            <span
                class="image-zoom-status"
                :class="{ 'is-faded': !zoomStatusVisible }"
                aria-label="Zoom level"
                title="Zoom relative to fit">
                {{ Number((view.zoom * 100).toFixed(1)) }}%
            </span>
        </div>
        <button
            v-if="enabled"
            type="button"
            class="slice-strip slice-strip-bottom"
            :aria-label="`Vertical slice selector for ${image.name}`"
            title="Move to preview a vertical slice; click to open its graph"
            @pointermove="preview($event, 'vertical')"
            @pointerleave="selection = undefined"
            @focus="center('vertical')"
            @blur="selection = undefined"
            @click="choose($event, 'vertical')"
            @keydown="keyboard($event, 'vertical')">
            <span
                class="strip-range"
                :style="{
                    left: `${rect.left}px`,
                    width: `${rect.width}px`
                }"></span>
            <span class="strip-label">
                {{ image.axes?.column.label ?? "Column" }}
            </span>
        </button>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type {
    ImageCrop,
    PolygonPoint,
    SliceOrientation,
    PixelData
} from "@nova/plugin-sdk";
import ImageAxes from "@/components/image/ImageAxes.vue";
import ImageCropOverlay from "@/components/image/ImageCropOverlay.vue";
import ImageMeasurementOverlay from "@/components/image/ImageMeasurementOverlay.vue";
import ImageRegionOverlay from "@/components/image/ImageRegionOverlay.vue";
import {
    MIN_IMAGE_ZOOM,
    MAX_IMAGE_ZOOM,
    ZOOM_STEP_FACTOR,
    MAX_ZOOM_WHEEL_DELTA,
    WHEEL_ZOOM_SENSITIVITY,
    KEYBOARD_PAN_FRACTION,
    ZOOM_STATUS_DURATION_MS
} from "@/constants/image-view";
import { axisCoordinate } from "@/types/axes";
import type { ImageInfo } from "@/types/image";
import { isStandardImage } from "@/types/image-edit";
import {
    DEFAULT_IMAGE_VIEW,
    type ImageLinkView,
    type ImageLinkPoint
} from "@/types/image-link";
import type { MeasurementTool } from "@/types/measurement";
import type { PixelPosition } from "@/types/pixel";
import type { PolygonDraft } from "@/types/region";
import type { LinkedSlicePreview, SliceSelection } from "@/types/slice";
import { previewPixel } from "@/utils/image-pixel";
import { sliceAtOffset } from "@/utils/image-slice";
import { relativeSlice } from "@/utils/linked-slices";
import { slicePosition } from "@/utils/slice-axes";

/** Coalesce pointer motion before an original-source pixel read. */
const PIXEL_INSPECTION_DELAY_MS = 150;
/** Coordinate label precision and accelerated slice movement are separate policies. */
const COORDINATE_SIGNIFICANT_DIGITS = 10;
const FAST_SLICE_STEP_PIXELS = 10;

const props = defineProps<{
    measurement?: MeasurementTool | undefined;

    linked?: boolean;

    linkedSlice?: LinkedSlicePreview | undefined;

    navigation?: ImageLinkView | undefined;

    linkedCursor?: ImageLinkPoint | undefined;

    linkedPixel?: ImageLinkPoint | undefined;

    previewUrl?: string | undefined;

    image: ImageInfo;

    enabled: boolean;

    inspect?: boolean;

    axes?: boolean;

    drawing?: boolean;

    focusDrawing?: boolean;

    cropping?: boolean;

    polygon?: PolygonPoint[] | undefined;

    polygonPreview?: PolygonDraft | undefined;
}>();

const emit = defineEmits<{
    axisSelect: [selection: { dimension: "row" | "column"; id: string }];
    closeMeasurement: [];

    dimensions: [size: { width: number; height: number }];

    navigation: [view: ImageLinkView];

    linkCursor: [point: ImageLinkPoint | undefined];

    pixelHover: [point: ImageLinkPoint | undefined];

    slice: [selection: SliceSelection];

    slicePreview: [selection: SliceSelection | undefined];

    region: [polygon: PolygonPoint[]];

    polygonPreview: [draft: PolygonDraft | undefined];

    cancelRegion: [];

    crop: [selection: ImageCrop];

    cancelCrop: [];
}>();

const cropOverlay = ref<InstanceType<typeof ImageCropOverlay>>();
const regionOverlay = ref<InstanceType<typeof ImageRegionOverlay>>();
const viewport = ref<HTMLDivElement>();
let observer: ResizeObserver | undefined;
const width = ref(0);
const height = ref(0);
const naturalWidth = ref(0);
const naturalHeight = ref(0);
const selection = ref<SliceSelection>();
const pinnedColor = ref<{ hex: string; rgba: number[] }>();
const copiedColor = ref(false);
const pixelPosition = ref<PixelPosition>();
const pixelData = ref<PixelData>();
const pixelError = ref("");
let pixelTimer: ReturnType<typeof setTimeout> | undefined;
let pixelVersion = 0;
let pixelRunning = false;

let lastPointer:
    | {
          clientX: number;

          clientY: number;
      }
    | undefined;

let pendingPixel:
    | {
          image: ImageInfo;

          position: PixelPosition;

          version: number;
      }
    | undefined;

const zoomStatusVisible = ref((props.navigation?.zoom ?? 1) !== 1);
let zoomStatusTimer: ReturnType<typeof setTimeout> | undefined;
let linkPointer: Pick<MouseEvent, "clientX" | "clientY"> | undefined;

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

const displayedSelection = computed(() => {
    if (
        props.linked &&
        props.linkedSlice &&
        !props.cropping &&
        !props.drawing
    ) {
        return relativeSlice(
            { width: sourceWidth.value, height: sourceHeight.value },
            props.linkedSlice.orientation,
            props.linkedSlice.fraction
        );
    }
    return selection.value;
});

const standardImage = computed(() => isStandardImage(props.image));

const sampledColor = computed(() => {
    return (
        pinnedColor.value ??
        (pixelData.value?.rgba && pixelData.value.hex
            ? { hex: pixelData.value.hex, rgba: pixelData.value.rgba }
            : undefined)
    );
});

const sourceWidth = computed(() => props.image.width ?? naturalWidth.value);
const sourceHeight = computed(() => props.image.height ?? naturalHeight.value);

const imageAxes = computed(
    () =>
        props.image.axes ?? {
            row: {
                label: "Row",
                unit: "pixel" as const,
                origin: 0,
                spacing: 1
            },
            column: {
                label: "Column",
                unit: "pixel" as const,
                origin: 0,
                spacing: 1
            }
        }
);

/** Show the selected metadata coordinate for each dimension while retaining source indices. */
const displayedCoordinates = computed(() =>
    (pixelData.value?.coordinates ?? []).filter(item => {
        if (!item.dimension || !item.axisId) {
            return true;
        }
        const selection = props.image.axisSelection?.[item.dimension];
        if (
            selection &&
            props.image.axisOptions?.[item.dimension]?.some(
                option => option.id === selection
            )
        ) {
            return item.axisId === selection;
        }
        const axis = props.image.axes?.[item.dimension];
        return !axis || item.label === axis.label;
    })
);

const view = computed(() => props.navigation ?? DEFAULT_IMAGE_VIEW);

const rect = computed(() => {
    const w = naturalWidth.value || sourceWidth.value;
    const h = naturalHeight.value || sourceHeight.value;
    const scale = w && h ? Math.min(width.value / w, height.value / h) : 0;

    return {
        left: width.value / 2 - view.value.x * w * scale * view.value.zoom,
        top: height.value / 2 - view.value.y * h * scale * view.value.zoom,
        width: w * scale * view.value.zoom,
        height: h * scale * view.value.zoom
    };
});

const lineStyle = computed(() => {
    if (!displayedSelection.value) {
        return {};
    }

    const horizontal = displayedSelection.value.orientation === "horizontal";
    const fraction =
        (displayedSelection.value.index + 0.5) /
        (horizontal ? sourceHeight.value : sourceWidth.value);

    if (horizontal) {
        return {
            left: `${rect.value.left}px`,
            top: `${rect.value.top + fraction * rect.value.height}px`,
            width: `${rect.value.width}px`,
            height: "2px"
        };
    }
    return {
        left: `${rect.value.left + fraction * rect.value.width}px`,
        top: `${rect.value.top}px`,
        width: "2px",
        height: `${rect.value.height}px`
    };
});

watch(selection, value => emit("slicePreview", value));

watch(
    () => [props.inspect, props.image],
    () => {
        pinnedColor.value = undefined;
        copiedColor.value = false;
    }
);

watch(() => view.value.zoom, showZoomStatus);

watch(
    () => props.navigation,
    () => {
        if (lastPointer) {
            refreshPixel();
        }
        if (linkPointer && props.linked) {
            hoverLink(linkPointer);
        }
    }
);

watch(() => [props.inspect, props.image], leavePixel);

watch(
    [
        () => props.linkedPixel,
        () => props.inspect,
        () => props.image,
        () => props.drawing,
        () => props.cropping
    ],
    () => {
        if (
            props.linkedPixel &&
            props.inspect &&
            !standardImage.value &&
            !props.drawing &&
            !props.cropping
        ) {
            const row = Math.max(
                0,
                Math.min(
                    sourceHeight.value - 1,
                    Math.floor(props.linkedPixel.y * sourceHeight.value)
                )
            );
            const column = Math.max(
                0,
                Math.min(
                    sourceWidth.value - 1,
                    Math.floor(props.linkedPixel.x * sourceWidth.value)
                )
            );
            if (sourceWidth.value > 0 && sourceHeight.value > 0) {
                schedulePixel(row, column);
            }
        } else if (!lastPointer) {
            clearPixel();
        }
    },
    { immediate: true }
);

watch(
    () => props.enabled,
    () => {
        selection.value = undefined;
    }
);

/**
 * Sample the clicked pixel exactly; a second click resumes live sampling.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
async function pinColor(event: MouseEvent) {
    if (
        !standardImage.value ||
        !props.inspect ||
        props.drawing ||
        props.cropping
    ) {
        return;
    }
    copiedColor.value = false;
    if (pinnedColor.value) {
        pinnedColor.value = undefined;
        return;
    }
    const point = imagePoint(event);
    if (!point) {
        return;
    }
    try {
        const color = await previewPixel(
            props.image,
            Math.min(sourceHeight.value - 1, Math.floor(point.row)),
            Math.min(sourceWidth.value - 1, Math.floor(point.column))
        );
        if (props.inspect && color.hex && color.rgba) {
            pinnedColor.value = { hex: color.hex, rgba: color.rgba };
        }
    } catch (cause) {
        pixelError.value =
            cause instanceof Error ? cause.message : "Unable to sample color.";
    }
}

/** Copy the selected display RGB color for use in other editing tools. */
async function copyColor() {
    if (!sampledColor.value) {
        return;
    }
    await navigator.clipboard.writeText(sampledColor.value.hex);
    copiedColor.value = true;
}

/** Briefly reveal fit status; magnified views keep their zoom level visible. */
function showZoomStatus() {
    clearTimeout(zoomStatusTimer);
    zoomStatusVisible.value = true;
    if (view.value.zoom === 1) {
        zoomStatusTimer = setTimeout(() => {
            zoomStatusVisible.value = false;
        }, ZOOM_STATUS_DURATION_MS);
    }
}

/**
 * Clamp linked navigation without allowing nonfinite or unbounded source
 * positions.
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
 * Zoom about the current image center, retaining a shared normalized position.
 *
 * @param zoom - Fit-relative zoom factor; one fits the source to the viewport.
 */
function changeZoom(zoom: number) {
    navigate(view.value.x, view.value.y, zoom);
}

/**
 * Wheel zoom anchors the source location underneath the pointer.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function zoomWheel(event: WheelEvent) {
    if (
        props.drawing ||
        props.cropping ||
        !viewport.value ||
        !rect.value.width
    ) {
        return;
    }
    event.preventDefault();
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
    const bounds = viewport.value.getBoundingClientRect();
    const x = event.clientX - bounds.left,
        y = event.clientY - bounds.top;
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
 * Pan only image content; drawing and crop gestures keep their existing
 * controls.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function startPan(event: PointerEvent) {
    if (
        props.drawing ||
        props.cropping ||
        (props.inspect && standardImage.value) ||
        event.button !== 0 ||
        !rect.value.width
    ) {
        return;
    }
    event.preventDefault();
    viewport.value?.setPointerCapture(event.pointerId);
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
 * Convert a drag into source-relative displacement for every linked receiver.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function movePan(event: PointerEvent) {
    if (!pan || pan.id !== event.pointerId) {
        return;
    }
    navigate(
        pan.view.x - (event.clientX - pan.x) / pan.width,
        pan.view.y - (event.clientY - pan.y) / pan.height,
        pan.view.zoom
    );
}

/**
 * Publish hover coordinates independently from optional numerical pixel
 * inspection.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function hoverLink(event: Pick<MouseEvent, "clientX" | "clientY">) {
    if (!props.linked) {
        return;
    }
    linkPointer = { clientX: event.clientX, clientY: event.clientY };
    const point = imagePoint(event);

    emit(
        "linkCursor",
        point
            ? {
                  x: point.column / sourceWidth.value,
                  y: point.row / sourceHeight.value
              }
            : undefined
    );
}

/**
 * Offer keyboard equivalents for image navigation and fitting.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function navigationKey(event: KeyboardEvent) {
    if (props.drawing || props.cropping) {
        return;
    }
    if (event.key === "+" || event.key === "=") {
        changeZoom(view.value.zoom * ZOOM_STEP_FACTOR);
    } else if (event.key === "-") {
        changeZoom(view.value.zoom / ZOOM_STEP_FACTOR);
    } else if (event.key === "0" || event.key === "Home") {
        emit("navigation", { ...DEFAULT_IMAGE_VIEW });
    } else if (event.key.startsWith("Arrow")) {
        navigate(
            view.value.x +
                (event.key === "ArrowRight"
                    ? KEYBOARD_PAN_FRACTION
                    : event.key === "ArrowLeft"
                      ? -KEYBOARD_PAN_FRACTION
                      : 0),
            view.value.y +
                (event.key === "ArrowDown"
                    ? KEYBOARD_PAN_FRACTION
                    : event.key === "ArrowUp"
                      ? -KEYBOARD_PAN_FRACTION
                      : 0),
            view.value.zoom
        );
    } else {
        return;
    }
    event.preventDefault();
}

/**
 * Convert viewport pointer coordinates to source-pixel edge coordinates.
 *
 * @returns A fractional row/column position, or undefined when the pointer
 * is in letterboxing or the fitted image is not ready.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function imagePoint(
    event: Pick<MouseEvent, "clientX" | "clientY">
): PolygonPoint | undefined {
    if (!viewport.value || !rect.value.width || !rect.value.height) {
        return;
    }

    const bounds = viewport.value.getBoundingClientRect();
    const x = event.clientX - bounds.left - rect.value.left,
        y = event.clientY - bounds.top - rect.value.top;

    if (x < 0 || y < 0 || x > rect.value.width || y > rect.value.height) {
        return;
    }

    return {
        row: (y / rect.value.height) * sourceHeight.value,
        column: (x / rect.value.width) * sourceWidth.value
    };
}

/**
 * Invalidate in-flight pixel results and clear the current inspection
 * readout.
 */
function clearPixel() {
    clearTimeout(pixelTimer);
    pendingPixel = undefined;
    pixelVersion++;
    pixelPosition.value = undefined;
    pixelData.value = undefined;
    pixelError.value = "";
}

/**
 * Forget the pointer location and clear inspection when it leaves the
 * image viewport.
 */
function leavePixel() {
    emit("pixelHover", undefined);
    lastPointer = undefined;
    clearPixel();
}

/**
 * Update the drawing cursor or schedule inspection at the latest pointer
 * location.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function inspectPixel(event: PointerEvent) {
    if (props.cropping) {
        return;
    }

    if (props.drawing) {
        return;
    }

    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    refreshPixel();
}

/**
 * Map the pointer through the fitted image and debounce source reads for
 * the selected pixel.
 */
function refreshPixel() {
    if (
        !props.inspect ||
        props.drawing ||
        props.cropping ||
        !viewport.value ||
        !lastPointer
    ) {
        return;
    }

    const event = lastPointer;
    const bounds = viewport.value.getBoundingClientRect();

    // Pointer events can arrive before ResizeObserver delivers the new size.
    if (bounds.width > 0 && bounds.height > 0) {
        width.value = bounds.width;
        height.value = bounds.height;
    }

    const column = sliceAtOffset(
        event.clientX - bounds.left,
        rect.value.left,
        rect.value.width,
        sourceWidth.value
    );
    const row = sliceAtOffset(
        event.clientY - bounds.top,
        rect.value.top,
        rect.value.height,
        sourceHeight.value
    );

    if (row === null || column === null) {
        emit("pixelHover", undefined);
        clearPixel();

        return;
    }

    if (!standardImage.value) {
        emit("pixelHover", {
            x: (column + 0.5) / sourceWidth.value,
            y: (row + 0.5) / sourceHeight.value
        });
    }
    schedulePixel(row, column);
}

/**
 * Queue local or linked pixel inspection through the same versioned, debounced
 * reader.
 *
 * @param row - Zero-based source row position.
 * @param column - Zero-based source column position.
 */
function schedulePixel(row: number, column: number) {
    if (
        pixelPosition.value?.row === row &&
        pixelPosition.value?.column === column
    ) {
        return;
    }

    clearPixel();
    pixelPosition.value = { row, column };

    const request = {
        image: props.image,
        position: { row, column },
        version: pixelVersion
    };

    // Coalesce pointer movement and allow only one source read at a time.
    pixelTimer = setTimeout(() => {
        pendingPixel = request;
        void readPixel();
    }, PIXEL_INSPECTION_DELAY_MS);
}

/**
 * Read one pending source or preview value at a time.
 *
 * Requests carry a version token so closing inspection, changing scaling, or
 * moving to another pixel cannot display an obsolete response.
 */
async function readPixel() {
    if (pixelRunning || !pendingPixel) {
        return;
    }

    const request = pendingPixel;

    pendingPixel = undefined;
    pixelRunning = true;

    try {
        const { image, position } = request;
        let data;

        if (image.supportsSourcePixels) {
            data = await window.images!.pixel(
                image.path,
                image.pluginId,
                position.row,
                position.column,
                image.scaling,
                ...(image.rasterBand !== undefined ? [image.rasterBand] : [])
            );
        } else {
            data = await previewPixel(image, position.row, position.column);
        }

        if (request.version === pixelVersion) {
            pixelData.value = data;
        }
    } catch (cause) {
        if (request.version === pixelVersion) {
            pixelError.value =
                cause instanceof Error
                    ? cause.message
                    : "Unable to read pixel.";
        }
    } finally {
        pixelRunning = false;

        if (pendingPixel) {
            void readPixel();
        }
    }
}

/**
 * Preserve geographic/map coordinates to ten significant digits.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Preserve geographic/map coordinates to ten significant digits.
 */
function coordinate(value: number) {
    return Number(value.toPrecision(COORDINATE_SIGNIFICANT_DIGITS)).toString();
}

/**
 * Record decoded preview dimensions so fitting and source-coordinate
 * mapping can be updated.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function loaded(event: Event) {
    const image = event.target as HTMLImageElement;

    naturalWidth.value = image.naturalWidth;
    naturalHeight.value = image.naturalHeight;
    if (standardImage.value && (!props.image.width || !props.image.height)) {
        emit("dimensions", {
            width: image.naturalWidth,
            height: image.naturalHeight
        });
    }
    refreshPixel();
}

/**
 * Position a slice preview from pointer movement along a horizontal or
 * vertical selector.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @param orientation - Horizontal or vertical source slice orientation.
 */
function preview(event: MouseEvent, orientation: SliceOrientation) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const horizontal = orientation === "horizontal";
    const index = sliceAtOffset(
        horizontal ? event.clientY - bounds.top : event.clientX - bounds.left,
        horizontal ? rect.value.top : rect.value.left,
        horizontal ? rect.value.height : rect.value.width,
        horizontal ? sourceHeight.value : sourceWidth.value
    );

    selection.value = index === null ? undefined : { orientation, index };
}

/**
 * Emit the selected source row or column for a new slice graph.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @param orientation - Horizontal or vertical source slice orientation.
 */
function choose(event: MouseEvent, orientation: SliceOrientation) {
    // Keyboard activation synthesizes a click without pointer coordinates.
    if (event.detail !== 0) {
        preview(event, orientation);
    }

    if (selection.value?.orientation === orientation) {
        emit("slice", { ...selection.value });
    }
}

/**
 * Initialize a focused slice selector to the center of its source
 * dimension.
 *
 * @param orientation - Horizontal or vertical source slice orientation.
 */
function center(orientation: SliceOrientation) {
    const length =
        orientation === "horizontal" ? sourceHeight.value : sourceWidth.value;

    if (length > 0) {
        selection.value = { orientation, index: Math.floor(length / 2) };
    }
}

/**
 * Move or confirm a focused slice selection using keyboard navigation.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @param orientation - Horizontal or vertical source slice orientation.
 */
function keyboard(event: KeyboardEvent, orientation: SliceOrientation) {
    if (event.key === "Escape") {
        event.preventDefault();
        selection.value = undefined;
        return;
    }
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[
        event.key
    ];

    if (delta === undefined) {
        return;
    }

    event.preventDefault();

    if (selection.value?.orientation !== orientation) {
        center(orientation);
    }

    if (!selection.value) {
        return;
    }

    const length =
        orientation === "horizontal" ? sourceHeight.value : sourceWidth.value;

    selection.value = {
        orientation,
        index: Math.max(
            0,
            Math.min(
                length - 1,
                selection.value.index +
                    delta * (event.shiftKey ? FAST_SLICE_STEP_PIXELS : 1)
            )
        )
    };
}

onMounted(() => {
    observer = new ResizeObserver(entries => {
        const size = entries[0]?.contentRect;

        if (
            size &&
            (size.width !== width.value || size.height !== height.value)
        ) {
            width.value = size.width;
            height.value = size.height;

            if (lastPointer) {
                refreshPixel();
            }
        }
    });

    if (viewport.value) {
        observer.observe(viewport.value);
    }
});

onBeforeUnmount(() => {
    clearTimeout(zoomStatusTimer);
    emit("linkCursor", undefined);
    emit("slicePreview", undefined);
    leavePixel();
    observer?.disconnect();
});
</script>

<style scoped>
.linked-crosshair {
    position: absolute;
    width: 18px;
    height: 18px;
    transform: translate(-50%, -50%);
    pointer-events: none;
    z-index: 3;
}

.linked-crosshair::before,
.linked-crosshair::after {
    content: "";
    position: absolute;
    background: #ffe66d;
    box-shadow: 0 0 2px #000;
}

.linked-crosshair::before {
    width: 18px;
    height: 1px;
    top: 9px;
}
.linked-crosshair::after {
    height: 18px;
    width: 1px;
    left: 9px;
}

.slice-image {
    display: grid;
    --axis-width: 0px;
    --axis-height: 0px;
    --slice-size: 0px;
    grid-template-columns: var(--axis-width) var(--slice-size) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) var(--slice-size) var(--axis-height);
    width: 100%;
    height: 100%;
    min-height: 0;
    min-width: 0;
}

.slice-image.enabled {
    --slice-size: 28px;
    background: #263b51;
}

.slice-image.axes-enabled {
    --axis-width: 78px;
    --axis-height: 50px;
}

.slice-viewport {
    position: relative;
    grid-column: 3;
    grid-row: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.image-zoom-status {
    opacity: 1;
    transition: opacity 300ms ease;
    position: absolute;
    right: 8px;
    bottom: 6px;
    padding: 3px 6px;
    border-radius: 3px;
    background: var(--nova-surface);
    color: var(--nova-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
}

.image-zoom-status.is-faded {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .image-zoom-status {
        transition: none;
    }
}

.slice-viewport img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.slice-strip {
    position: relative;
    border: 0;
    padding: 0;
    background: #263b51;
    color: #d9e7f5;
    font: 10px sans-serif;
    cursor: crosshair;
    overflow: hidden;
}

.slice-strip-left {
    grid-column: 2;
    grid-row: 1;
}

.slice-strip-bottom {
    grid-column: 3;
    grid-row: 2;
}

.strip-range {
    position: absolute;
    background: #365572;
    inset: 0;
}

.strip-label {
    position: relative;
    pointer-events: none;
}

.slice-strip-left .strip-label {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
}

.slice-strip:focus-visible {
    outline: 2px solid #ffca28;
    outline-offset: -2px;
}

.slice-line {
    position: absolute;
    background: #ffca28;
    box-shadow: 0 0 2px #111;
    pointer-events: none;
}

.slice-index {
    position: absolute;
    left: 8px;
    bottom: 8px;
    color: #fff;
    background: #162330df;
    border-radius: 3px;
    padding: 3px 6px;
    font-size: 11px;
    pointer-events: none;
}

.slice-viewport.inspecting {
    cursor: crosshair;
}

.slice-viewport.eyedropper {
    cursor: crosshair;
}

.eyedropper-color {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.eyedropper-swatch {
    width: 24px;
    height: 24px;
    border: 1px solid currentColor;
    display: inline-block;
}

.eyedropper-color button {
    pointer-events: auto;
    cursor: pointer;
}

.pixel-readout {
    position: absolute;
    left: 8px;
    top: 8px;
    max-width: calc(100% - 16px);
    padding: 5px 8px;
    border-radius: 3px;
    background: #162330ed;
    color: white;
    font-size: 11px;
    pointer-events: none;
    overflow-wrap: anywhere;
}
</style>
