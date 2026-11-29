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
import { isStandardImage } from "@/types/image-edit";
import {
    DEFAULT_IMAGE_VIEW,
    type ImageLinkView,
    type ImageLinkPoint
} from "@/types/image-link";
import type {
    ImageCrop,
    PolygonPoint,
    SliceOrientation,
    PixelData
} from "@nova/plugin-sdk";
import type { PolygonDraft } from "@/types/region";
import { slicePosition } from "@/utils/slice-axes";
import ImageCropOverlay from "@/components/image/ImageCropOverlay.vue";
import ImageMeasurementOverlay from "@/components/image/ImageMeasurementOverlay.vue";
import type { MeasurementTool } from "@/types/measurement";
import ImageRegionOverlay from "@/components/image/ImageRegionOverlay.vue";
import ImageAxes from "@/components/image/ImageAxes.vue";
import { axisCoordinate } from "@/types/axes";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { ImageInfo } from "@/types/image";
import { relativeSlice } from "@/utils/linked-slices";
import type { LinkedSlicePreview, SliceSelection } from "@/types/slice";
import { sliceAtOffset } from "@/utils/image-slice";
import { previewPixel } from "@/utils/image-pixel";
import type { PixelPosition } from "@/types/pixel";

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
const displayedSelection = computed(() =>
    props.linked && props.linkedSlice && !props.cropping && !props.drawing
        ? relativeSlice(
              { width: sourceWidth.value, height: sourceHeight.value },
              props.linkedSlice.orientation,
              props.linkedSlice.fraction
          )
        : selection.value
);
watch(selection, value => emit("slicePreview", value));

const standardImage = computed(() => isStandardImage(props.image));
const pinnedColor = ref<{ hex: string; rgba: number[] }>();
const sampledColor = computed(
    () =>
        pinnedColor.value ??
        (pixelData.value?.rgba && pixelData.value.hex
            ? { hex: pixelData.value.hex, rgba: pixelData.value.rgba }
            : undefined)
);
const copiedColor = ref(false);

/** Sample the clicked pixel exactly; a second click resumes live sampling. */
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

watch(
    () => [props.inspect, props.image],
    () => {
        pinnedColor.value = undefined;
        copiedColor.value = false;
    }
);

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
const zoomStatusVisible = ref(view.value.zoom !== 1);
let zoomStatusTimer: ReturnType<typeof setTimeout> | undefined;

/** Briefly reveal fit status; magnified views keep their zoom level visible. */
function showZoomStatus() {
    clearTimeout(zoomStatusTimer);
    zoomStatusVisible.value = true;
    if (view.value.zoom === 1) {
        zoomStatusTimer = setTimeout(() => {
            zoomStatusVisible.value = false;
        }, 1500);
    }
}

watch(() => view.value.zoom, showZoomStatus);

let linkPointer: Pick<MouseEvent, "clientX" | "clientY"> | undefined;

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

/** Clamp linked navigation without allowing nonfinite or unbounded source positions. */
function navigate(x: number, y: number, zoom: number) {
    zoom = Math.max(1, Math.min(32, zoom));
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

/** Zoom about the current image center, retaining a shared normalized position. */
function changeZoom(zoom: number) {
    navigate(view.value.x, view.value.y, zoom);
}

/** Wheel zoom anchors the source location underneath the pointer. */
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
        1,
        Math.min(
            32,
            view.value.zoom *
                Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.005)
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

/** Pan only image content; drawing and crop gestures keep their existing controls. */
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

/** Convert a drag into source-relative displacement for every linked receiver. */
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

/** Publish hover coordinates independently from optional numerical pixel inspection. */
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

/** Offer keyboard equivalents for image navigation and fitting. */
function navigationKey(event: KeyboardEvent) {
    if (props.drawing || props.cropping) {
        return;
    }
    if (event.key === "+" || event.key === "=") {
        changeZoom(view.value.zoom * 1.25);
    } else if (event.key === "-") {
        changeZoom(view.value.zoom / 1.25);
    } else if (event.key === "0" || event.key === "Home") {
        emit("navigation", { ...DEFAULT_IMAGE_VIEW });
    } else if (event.key.startsWith("Arrow")) {
        navigate(
            view.value.x +
                (event.key === "ArrowRight"
                    ? 0.05
                    : event.key === "ArrowLeft"
                      ? -0.05
                      : 0),
            view.value.y +
                (event.key === "ArrowDown"
                    ? 0.05
                    : event.key === "ArrowUp"
                      ? -0.05
                      : 0),
            view.value.zoom
        );
    } else {
        return;
    }
    event.preventDefault();
}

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

    return horizontal
        ? {
              left: `${rect.value.left}px`,
              top: `${rect.value.top + fraction * rect.value.height}px`,
              width: `${rect.value.width}px`,
              height: "2px"
          }
        : {
              left: `${rect.value.left + fraction * rect.value.width}px`,
              top: `${rect.value.top}px`,
              width: "2px",
              height: `${rect.value.height}px`
          };
});

/**
 * Convert viewport pointer coordinates to source-pixel edge coordinates.
 *
 * @returns A fractional row/column position, or undefined when the pointer
 * is in letterboxing or the fitted image is not ready.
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

/** Queue local or linked pixel inspection through the same versioned, debounced reader. */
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
    }, 150);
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
        const data = image.supportsSourcePixels
            ? await window.images!.pixel(
                  image.path,
                  image.pluginId,
                  position.row,
                  position.column,
                  image.scaling,
                  ...(image.rasterBand !== undefined ? [image.rasterBand] : [])
              )
            : await previewPixel(image, position.row, position.column);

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

/**
 * Preserve geographic/map coordinates to ten significant digits.
 */
function coordinate(value: number) {
    return Number(value.toPrecision(10)).toString();
}

/**
 * Record decoded preview dimensions so fitting and source-coordinate
 * mapping can be updated.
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
                selection.value.index + delta * (event.shiftKey ? 10 : 1)
            )
        )
    };
}

watch(
    () => props.enabled,
    () => {
        selection.value = undefined;
    }
);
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
