<template>
    <q-dialog :model-value="true" persistent @hide="$emit('close')">
        <q-card class="nova-dialog-card editor-card">
            <ClassificationBanner :marking="classification" scope="Product" />
            <q-card-section class="row items-center justify-between">
                <strong>Edit {{ image.name }}</strong>
                <q-btn
                    flat
                    dense
                    round
                    icon="close"
                    aria-label="Close image editor"
                    :disable="saving"
                    @click="$emit('close')" />
            </q-card-section>
            <q-card-section class="editor-body">
                <div class="editor-options">
                    <q-select
                        v-model="tool"
                        :options="imageEditorTools"
                        emit-value
                        map-options
                        outlined
                        dense
                        label="Editing tool" />
                    <template v-if="tool === 'background'">
                        <q-checkbox
                            v-model="adjustments.removeBackground"
                            label="Remove matching colors" />
                        <label>
                            Background color
                            <input
                                v-model="adjustments.background"
                                type="color"
                                aria-label="Background color" />
                        </label>
                        <p>
                            Click the preview to choose a background color.
                            Matching colors throughout the image become
                            transparent.
                        </p>
                        <label>Tolerance: {{ adjustments.tolerance }}%</label>
                        <q-slider
                            v-model="adjustments.tolerance"
                            :min="0"
                            :max="100"
                            label
                            aria-label="Background tolerance" />
                    </template>
                    <template v-else-if="tool === 'erase'">
                        <p>
                            Drag on the preview to erase pixels to transparency.
                        </p>
                        <q-input
                            v-model.number="brushSize"
                            type="number"
                            :min="1"
                            :max="MAX_BRUSH_WIDTH_PX"
                            outlined
                            dense
                            label="Brush size (source pixels)" />
                        <q-btn
                            flat
                            no-caps
                            label="Undo Stroke"
                            :disable="!strokeCount"
                            @click="undoStroke" />
                        <q-btn
                            flat
                            no-caps
                            label="Clear Erasing"
                            :disable="!strokeCount"
                            @click="clearStrokes" />
                    </template>
                    <ImageDrawingControls
                        v-else-if="tool === 'draw'"
                        v-model="drawing"
                        :count="drawingCount"
                        @undo="undoDrawing"
                        @clear="clearDrawing" />
                    <template v-else-if="tool === 'brightness'">
                        <label>Brightness: {{ adjustments.brightness }}%</label>
                        <q-slider
                            v-model="adjustments.brightness"
                            :min="-100"
                            :max="100"
                            label
                            aria-label="Brightness adjustment" />
                    </template>
                    <template v-else-if="tool === 'contrast'">
                        <label>Contrast: {{ adjustments.contrast }}%</label>
                        <q-slider
                            v-model="adjustments.contrast"
                            :min="-100"
                            :max="100"
                            label
                            aria-label="Contrast adjustment" />
                    </template>
                    <template v-else-if="tool === 'recolor'">
                        <label>
                            Tint color
                            <input
                                v-model="adjustments.recolor"
                                type="color"
                                aria-label="Tint color" />
                        </label>
                        <label>
                            Tint strength: {{ adjustments.recolorStrength }}%
                        </label>
                        <q-slider
                            v-model="adjustments.recolorStrength"
                            :min="0"
                            :max="100"
                            label
                            aria-label="Tint strength" />
                    </template>
                    <template v-else-if="tool === 'effects'">
                        <q-select
                            v-model="adjustments.effect"
                            :options="effects"
                            emit-value
                            map-options
                            outlined
                            dense
                            label="Artistic effect" />
                    </template>
                    <template v-else-if="tool === 'transparency'">
                        <label>Opacity: {{ adjustments.opacity }}%</label>
                        <q-slider
                            v-model="adjustments.opacity"
                            :min="0"
                            :max="100"
                            label
                            aria-label="Image opacity" />
                    </template>
                    <template v-else-if="tool === 'resize'">
                        <q-checkbox
                            v-model="lockAspect"
                            label="Lock aspect ratio" />
                        <q-input
                            :model-value="outputWidth"
                            type="number"
                            outlined
                            dense
                            label="Width (pixels)"
                            :min="1"
                            :max="16384"
                            @update:model-value="resizeWidth" />
                        <q-input
                            :model-value="outputHeight"
                            type="number"
                            outlined
                            dense
                            label="Height (pixels)"
                            :min="1"
                            :max="16384"
                            @update:model-value="resizeHeight" />
                        <div class="row q-gutter-xs">
                            <q-btn
                                v-for="factor in [0.5, 2, 4]"
                                :key="factor"
                                flat
                                no-caps
                                :label="`${factor}× original`"
                                @click="scaleOriginal(factor)" />
                        </div>
                        <q-select
                            v-model="resampling"
                            :options="[
                                { label: 'Smooth', value: 'smooth' },
                                { label: 'Nearest neighbor', value: 'nearest' }
                            ]"
                            emit-value
                            map-options
                            outlined
                            dense
                            label="Resampling" />
                        <p>
                            Upscaling increases pixel dimensions; it does not
                            recover missing detail. Maximum 64 megapixels and
                            16,384 pixels per side.
                        </p>
                    </template>
                    <p v-if="/\.svg$/i.test(image.path)">
                        Applying these edits converts this SVG to a PNG at its
                        rendered dimensions.
                    </p>
                    <p>
                        {{ originalWidth }} × {{ originalHeight }} →
                        {{ outputWidth }} × {{ outputHeight }} pixels
                    </p>
                </div>
                <div class="editor-preview-pane">
                    <ImagePreviewControls
                        :zoom="previewNavigation.zoom.value"
                        :disabled="loading || !previewReady || saving"
                        :pan="previewNavigation.panMode.value"
                        @zoom="previewNavigation.changeZoom($event)"
                        @fit="previewNavigation.fit()"
                        @actual-size="previewNavigation.actualSize()"
                        @toggle-pan="
                            previewNavigation.panMode.value =
                                !previewNavigation.panMode.value
                        " />
                    <div
                        ref="previewViewport"
                        class="editor-preview"
                        :class="{ panning: previewNavigation.panMode.value }"
                        role="region"
                        aria-label="Image preview viewport"
                        tabindex="0"
                        @wheel="previewNavigation.wheel"
                        @keydown="previewNavigation.keyboard"
                        @pointerdown.capture="previewNavigation.startPan"
                        @pointermove.capture="previewNavigation.movePan"
                        @pointerup.capture="previewNavigation.endPan"
                        @pointercancel.capture="previewNavigation.endPan"
                        @lostpointercapture="previewNavigation.cancelPan">
                        <q-spinner
                            v-if="loading || (!previewReady && !!decoded)"
                            class="editor-preview-spinner"
                            size="32px"
                            aria-label="Loading editor image" />
                        <canvas
                            v-show="!loading && previewReady"
                            ref="preview"
                            tabindex="0"
                            :style="previewNavigation.canvasStyle.value"
                            aria-label="Image editing preview"
                            :class="{
                                erasing: tool === 'erase' || tool === 'draw',
                                sampling: tool === 'background'
                            }"
                            @pointerdown="startStroke"
                            @pointermove="moveStroke"
                            @pointerup="endStroke"
                            @pointercancel="cancelStroke"
                            @lostpointercapture="activeStroke = undefined" />
                    </div>
                </div>
            </q-card-section>
            <q-card-section
                v-if="error || !sizeValid"
                role="alert"
                class="text-negative">
                {{
                    error ||
                    "Choose positive integer dimensions within 64 megapixels and 16,384 pixels per side."
                }}
            </q-card-section>
            <q-card-actions align="right">
                <q-btn
                    flat
                    no-caps
                    icon="undo"
                    label="Undo"
                    title="Undo (Ctrl/Cmd+Z)"
                    :disable="loading || saving || !dialogCanUndo"
                    @click="moveDialogHistory('undo')" />
                <q-btn
                    flat
                    no-caps
                    icon="redo"
                    label="Redo"
                    title="Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)"
                    :disable="loading || saving || !dialogCanRedo"
                    @click="moveDialogHistory('redo')" />
                <q-btn
                    flat
                    no-caps
                    label="Reset All"
                    :disable="loading || saving"
                    @click="reset" />
                <q-btn
                    flat
                    no-caps
                    label="Cancel"
                    :disable="saving"
                    @click="$emit('close')" />
                <q-btn
                    color="primary"
                    no-caps
                    label="Apply"
                    :loading="saving"
                    :disable="
                        loading || !previewReady || !decoded || !sizeValid
                    "
                    @click="apply" />
            </q-card-actions>
            <ClassificationBanner :marking="classification" scope="Product" />
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ClassificationBanner from "@/components/classification/ClassificationBanner.vue";
import ImageDrawingControls from "@/components/image/ImageDrawingControls.vue";
import ImagePreviewControls from "@/components/image/ImagePreviewControls.vue";
import { useEditorPreview } from "@/composables/useEditorPreview";
import { PNG_DATA_URL_PREFIX } from "@/constants/image-data";
import {
    MAX_EDITOR_SIDE_PX,
    MAX_EDITOR_PIXELS,
    MAX_BRUSH_WIDTH_PX,
    DEFAULT_EDIT_HISTORY_LIMIT
} from "@/constants/image-editing";
import { DEFAULT_CLASSIFICATION_POLICY } from "@/types/classification";
import type { ImageInfo } from "@/types/image";
import {
    defaultDrawingSettings,
    type DrawingMark
} from "@/types/image-drawing";
import { imageEditorTools, type ImageEditorTool } from "@/types/image-edit";
import { productClassification } from "@/utils/classification";
import { EditHistory, undoShortcut } from "@/utils/edit-history";
import { renderDrawing } from "@/utils/image-drawing";
import {
    adjustPixels,
    defaultAdjustments,
    validEditorSize
} from "@/utils/image-editor";

/** Coalesce continuously edited controls into one undoable history entry. */
const HISTORY_COMMIT_DELAY_MS = 350;

/** One dialog state excludes UI selection but includes all image-affecting edits. */
interface EditorSnapshot {
    adjustments: ReturnType<typeof defaultAdjustments>;

    width: number;

    height: number;

    resampling: string;

    marks: DrawingMark[];
}

const props = defineProps<{
    image: ImageInfo;
    initialTool: ImageEditorTool;
    saving: boolean;
    saveError?: string;
}>();

const emit = defineEmits<{ close: []; apply: [png: string] }>();

const tool = ref(props.initialTool);
const adjustments = ref(defaultAdjustments());
const preview = ref<HTMLCanvasElement>();
const previewViewport = ref<HTMLDivElement>();
const loading = ref(true);
const previewReady = ref(false);
const error = ref("");

const originalWidth = ref(0),
    originalHeight = ref(0);

const outputWidth = ref(0),
    outputHeight = ref(0);

const lockAspect = ref(true);
const resampling = ref("smooth");
const brushSize = ref(30);

const effects = ["none", "grayscale", "sepia", "invert", "posterize"].map(
    value => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })
);

const drawing = ref(defaultDrawingSettings());
const strokes: DrawingMark[] = [];
const strokeCount = ref(0);
const drawingCount = ref(0);
let activeStroke: DrawingMark | undefined;
let pointerId: number | undefined;
let decoded: HTMLImageElement | undefined;
let frame: number | undefined;
let disposed = false;

const previewNavigation = useEditorPreview(
    previewViewport,
    outputWidth,
    outputHeight,
    () => loading.value || props.saving || !!activeStroke
);

let dialogHistory: EditHistory<EditorSnapshot> | undefined;
let historyTimer: ReturnType<typeof setTimeout> | undefined;
const historyRevision = ref(0);
const historyPending = ref(false);

const classification = computed(() =>
    productClassification(
        props.image,
        window.classificationPolicy ?? DEFAULT_CLASSIFICATION_POLICY
    )
);

const sizeValid = computed(() =>
    validEditorSize(outputWidth.value, outputHeight.value)
);

const dialogCanUndo = computed(() => {
    void historyRevision.value;
    return !!dialogHistory?.canUndo || historyPending.value;
});

const dialogCanRedo = computed(() => {
    void historyRevision.value;
    return !historyPending.value && !!dialogHistory?.canRedo;
});

watch(previewNavigation.renderScale, schedulePreview);

watch(
    [adjustments, outputWidth, outputHeight, resampling],
    () => {
        schedulePreview();
        queueDialogHistory();
    },
    { deep: true }
);

watch(
    () => props.saveError,
    value => {
        if (value) {
            error.value = value;
        }
    }
);

// A reactive count updates the undo buttons without making every brush point reactive.
watch([strokeCount, drawingCount], schedulePreview);

/**
 * Capture plain data so immutable snapshots never retain reactive proxies.
 *
 * @returns Captured plain data so immutable snapshots never retain reactive
 * proxies.
 */
function editorSnapshot(): EditorSnapshot {
    return {
        adjustments: { ...adjustments.value },
        width: outputWidth.value,
        height: outputHeight.value,
        resampling: resampling.value,
        marks: strokes.map(mark => ({
            ...mark,
            points: mark.points.map(point => ({ ...point }))
        }))
    };
}

/** Commit pending controls as one logical edit, coalescing continuous slider changes. */
function flushDialogHistory() {
    clearTimeout(historyTimer);
    historyPending.value = false;
    if (dialogHistory?.commit(editorSnapshot())) {
        historyRevision.value++;
    }
}

/** Delay control snapshots briefly so a slider gesture does not create dozens of undo entries. */
function queueDialogHistory() {
    if (
        !dialogHistory ||
        loading.value ||
        dialogHistory.matches(editorSnapshot())
    ) {
        return;
    }
    clearTimeout(historyTimer);
    historyPending.value = true;
    historyTimer = setTimeout(flushDialogHistory, HISTORY_COMMIT_DELAY_MS);
}

/**
 * Restore drawing and adjustments locally without applying or touching
 * workspace history.
 *
 * @param direction - Requested movement, dimension, or history direction.
 */
function moveDialogHistory(direction: "undo" | "redo") {
    if (props.saving || loading.value || activeStroke) {
        return;
    }
    flushDialogHistory();
    const state = dialogHistory?.move(direction);
    if (!state) {
        return;
    }
    adjustments.value = state.adjustments;
    outputWidth.value = state.width;
    outputHeight.value = state.height;
    resampling.value = state.resampling;
    strokes.splice(0, strokes.length, ...state.marks);
    updateMarkCounts();
    historyRevision.value++;
    schedulePreview();
}

/**
 * Capture modal shortcuts before they can affect the underlying image window.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function dialogHistoryKey(event: KeyboardEvent) {
    const direction = undoShortcut(event);
    if (!direction) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    moveDialogHistory(direction);
}

/**
 * Render colors and source-coordinate erase masks into any requested output
 * size.
 *
 * @param canvas - Workspace or image canvas element used for source geometry.
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 */
function render(canvas: HTMLCanvasElement, width: number, height: number) {
    if (!decoded) {
        return;
    }
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        throw new Error("Image editing is unavailable.");
    }
    context.imageSmoothingEnabled = resampling.value === "smooth";
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    adjustPixels(pixels.data, { ...adjustments.value, opacity: 100 });
    context.putImageData(pixels, 0, 0);
    context.save();
    context.scale(width / originalWidth.value, height / originalHeight.value);
    renderDrawing(context, strokes);
    context.restore();
    // Image opacity applies to both the source and newly drawn pixels.
    if (adjustments.value.opacity < 100) {
        context.globalCompositeOperation = "destination-in";
        context.globalAlpha = adjustments.value.opacity / 100;
        context.fillStyle = "#000000";
        context.fillRect(0, 0, width, height);
    }
}

/** Coalesce slider and brush updates into a bounded preview instead of full-resolution work. */
function schedulePreview() {
    if (frame !== undefined) {
        cancelAnimationFrame(frame);
    }
    frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!preview.value || !decoded || !sizeValid.value) {
            return;
        }
        const scale = previewNavigation.renderScale.value;
        if (!scale) {
            return;
        }
        try {
            render(
                preview.value,
                Math.max(1, Math.round(outputWidth.value * scale)),
                Math.max(1, Math.round(outputHeight.value * scale))
            );
            previewReady.value = true;
        } catch (cause) {
            error.value =
                cause instanceof Error ? cause.message : String(cause);
        }
    });
}

/**
 * Keep dimensions proportional when the aspect-ratio lock is enabled.
 *
 * @param value - Untrusted or current value to validate or transform.
 */
function resizeWidth(value: string | number | null) {
    outputWidth.value = Number(value);
    if (lockAspect.value) {
        outputHeight.value = Math.max(
            1,
            Math.round(
                (outputWidth.value * originalHeight.value) / originalWidth.value
            )
        );
    }
}

/**
 * Keep dimensions proportional when editing output height.
 *
 * @param value - Untrusted or current value to validate or transform.
 */
function resizeHeight(value: string | number | null) {
    outputHeight.value = Number(value);
    if (lockAspect.value) {
        outputWidth.value = Math.max(
            1,
            Math.round(
                (outputHeight.value * originalWidth.value) /
                    originalHeight.value
            )
        );
    }
}

/**
 * Set an explicit scale relative to the current source, including conventional
 * upscaling.
 *
 * @param factor - Multiplicative adjustment applied to the current value.
 */
function scaleOriginal(factor: number) {
    outputWidth.value = Math.max(1, Math.round(originalWidth.value * factor));
    outputHeight.value = Math.max(1, Math.round(originalHeight.value * factor));
}

/**
 * Convert display coordinates into the original pixel grid.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @returns Converted display coordinates into the original pixel grid.
 */
function pointAt(event: PointerEvent) {
    const bounds = preview.value!.getBoundingClientRect();
    return {
        x: Math.max(
            0,
            Math.min(
                originalWidth.value,
                ((event.clientX - bounds.left) / bounds.width) *
                    originalWidth.value
            )
        ),
        y: Math.max(
            0,
            Math.min(
                originalHeight.value,
                ((event.clientY - bounds.top) / bounds.height) *
                    originalHeight.value
            )
        )
    };
}

/**
 * Begin an erase stroke, or sample an original background color without
 * sampling adjusted output.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function startStroke(event: PointerEvent) {
    if (
        !decoded ||
        !previewReady.value ||
        props.saving ||
        event.button !== 0 ||
        activeStroke
    ) {
        return;
    }
    flushDialogHistory();
    const point = pointAt(event);
    if (tool.value === "background") {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.drawImage(
            decoded,
            Math.min(originalWidth.value - 1, Math.floor(point.x)),
            Math.min(originalHeight.value - 1, Math.floor(point.y)),
            1,
            1,
            0,
            0,
            1,
            1
        );
        const rgb = context.getImageData(0, 0, 1, 1).data;
        adjustments.value.background =
            "#" +
            Array.from(rgb.slice(0, 3))
                .map(n => n.toString(16).padStart(2, "0"))
                .join("");
        adjustments.value.removeBackground = true;
    } else if (tool.value === "erase" || tool.value === "draw") {
        const closedShape = ["rectangle", "ellipse"].includes(
            drawing.value.shape
        );
        if (
            tool.value === "draw" &&
            closedShape &&
            !drawing.value.outline &&
            !drawing.value.fill
        ) {
            return;
        }
        event.preventDefault();
        preview.value!.focus({ preventScroll: true });
        preview.value!.setPointerCapture(event.pointerId);
        pointerId = event.pointerId;
        const erasing = tool.value === "erase";

        activeStroke = {
            shape: erasing ? "erase" : drawing.value.shape,
            width: erasing
                ? Math.max(
                      1,
                      Math.min(MAX_BRUSH_WIDTH_PX, Number(brushSize.value) || 1)
                  )
                : closedShape && !drawing.value.outline
                  ? 0
                  : Math.max(
                        1,
                        Math.min(
                            MAX_BRUSH_WIDTH_PX,
                            Number(drawing.value.width) || 1
                        )
                    ),
            outlineColor: erasing ? "#000000" : drawing.value.outlineColor,
            ...(!erasing &&
                closedShape &&
                drawing.value.fill && { fillColor: drawing.value.fillColor }),
            points: [point]
        };
        strokes.push(activeStroke);
        updateMarkCounts();
        schedulePreview();
    }
}

/**
 * Extend only the captured pointer's source-coordinate stroke.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function moveStroke(event: PointerEvent) {
    if (!activeStroke || event.pointerId !== pointerId) {
        return;
    }
    const point = pointAt(event);
    if (
        ["brush", "erase"].includes(activeStroke.shape) ||
        activeStroke.points.length === 1
    ) {
        activeStroke.points.push(point);
    } else {
        activeStroke.points[1] = point;
    }
    schedulePreview();
}

/**
 * Finish drawing even if the pointer leaves the canvas.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function endStroke(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
        return;
    }
    moveStroke(event);
    activeStroke = undefined;
    if (preview.value?.hasPointerCapture(event.pointerId)) {
        preview.value.releasePointerCapture(event.pointerId);
    }
    pointerId = undefined;
    flushDialogHistory();
}

/** Keep button state reactive without proxying every brush coordinate. */
function updateMarkCounts() {
    strokeCount.value = strokes.filter(mark => mark.shape === "erase").length;
    drawingCount.value = strokes.length - strokeCount.value;
}

/**
 * Cancel an interrupted gesture rather than committing an incomplete shape.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function cancelStroke(event: PointerEvent) {
    if (event.pointerId !== pointerId || !activeStroke) {
        return;
    }
    strokes.splice(strokes.indexOf(activeStroke), 1);
    activeStroke = undefined;
    pointerId = undefined;
    updateMarkCounts();
    schedulePreview();
}

/**
 * Remove the latest mark of the selected kind, retaining paint/erase ordering.
 *
 * @param erase - Erase used by undo mark.
 */
function undoMark(erase: boolean) {
    flushDialogHistory();
    const index = strokes.findLastIndex(
        mark => (mark.shape === "erase") === erase
    );
    if (index >= 0) {
        strokes.splice(index, 1);
    }
    updateMarkCounts();
    schedulePreview();
    flushDialogHistory();
}

/**
 * Remove all operations of one kind, leaving other dialog edits intact.
 *
 * @param erase - Erase used by clear marks.
 */
function clearMarks(erase: boolean) {
    flushDialogHistory();
    for (let i = strokes.length - 1; i >= 0; i--) {
        if ((strokes[i]!.shape === "erase") === erase) {
            strokes.splice(i, 1);
        }
    }
    updateMarkCounts();
    schedulePreview();
    flushDialogHistory();
}

/** Undo the latest erase stroke. */
function undoStroke() {
    undoMark(true);
}

/** Clear erasing while retaining drawing and adjustments. */
function clearStrokes() {
    clearMarks(true);
}

/** Undo the latest painted stroke or shape. */
function undoDrawing() {
    undoMark(false);
}

/** Clear drawing while retaining erasing and adjustments. */
function clearDrawing() {
    clearMarks(false);
}

/** Reset all adjustments and dimensions to the opened source. */
function reset() {
    flushDialogHistory();
    adjustments.value = defaultAdjustments();
    scaleOriginal(1);
    strokes.length = 0;
    updateMarkCounts();
    drawing.value = defaultDrawingSettings();
    error.value = "";
    schedulePreview();
    flushDialogHistory();
}

/** Export a full-resolution PNG after previewing; the workspace persists it atomically. */
async function apply() {
    error.value = "";
    try {
        if (!sizeValid.value) {
            throw new Error("Invalid image dimensions.");
        }
        const canvas = document.createElement("canvas");
        render(canvas, outputWidth.value, outputHeight.value);
        const png = canvas.toDataURL("image/png");
        if (!png.startsWith(PNG_DATA_URL_PREFIX)) {
            throw new Error("Unable to allocate the edited image.");
        }
        emit("apply", png);
        canvas.width = canvas.height = 0;
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause);
    }
}

onMounted(async () => {
    window.addEventListener("keydown", dialogHistoryKey, true);
    try {
        decoded = new Image();
        decoded.src = /\.svg$/i.test(props.image.path)
            ? props.image.previewDataUrl!
            : await window.images!.editorSource(props.image.path);
        await decoded.decode();
        if (disposed) {
            return;
        }
        originalWidth.value = decoded.naturalWidth;
        originalHeight.value = decoded.naturalHeight;
        if (!validEditorSize(originalWidth.value, originalHeight.value)) {
            throw new Error(
                `This source exceeds the editor's ${MAX_EDITOR_PIXELS / 1_000_000} megapixel or ${MAX_EDITOR_SIDE_PX.toLocaleString("en-US")} pixel dimension limit.`
            );
        }
        scaleOriginal(1);
        // Keep the untouched source as the first undo state, including automatic background removal.
        dialogHistory = new EditHistory(
            editorSnapshot(),
            DEFAULT_EDIT_HISTORY_LIMIT
        );
        adjustments.value.removeBackground = tool.value === "background";
        if (adjustments.value.removeBackground) {
            flushDialogHistory();
        }
        schedulePreview();
    } catch (cause) {
        decoded = undefined;
        error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
        loading.value = false;
    }
});

onBeforeUnmount(() => {
    window.removeEventListener("keydown", dialogHistoryKey, true);
    clearTimeout(historyTimer);
    disposed = true;
    if (frame !== undefined) {
        cancelAnimationFrame(frame);
    }
});
</script>

<style scoped>
.editor-card {
    width: 1150px;
    max-width: 96vw;
    height: min(780px, calc(100dvh - 48px));
    display: flex;
    flex-direction: column;
}

.editor-body {
    display: flex;
    flex: 1;
    min-height: 0;
    gap: 20px;
    overflow: hidden;
}

.editor-options {
    flex: 0 0 260px;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.editor-options p {
    font-size: 12px;
    margin: 0;
}

.editor-options label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.editor-preview-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
}

.editor-preview {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 0 0 / 20px
        20px;
}

.editor-preview canvas {
    position: absolute;
    max-width: none;
    max-height: none;
    touch-action: none;
}

.editor-preview-spinner {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
}

.editor-preview.panning,
.editor-preview.panning canvas {
    cursor: grab;
}

.erasing,
.sampling {
    cursor: crosshair;
}

@media (max-width: 700px) {
    .editor-body {
        flex-direction: column;
    }

    .editor-options {
        flex-basis: auto;
        max-height: 180px;
    }
}
</style>
