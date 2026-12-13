<template>
    <svg
        v-if="polygon?.length || shownDraft.length"
        class="polygon-overlay"
        aria-label="Selected image region">
        <polygon
            v-if="polygon?.length && !shownDraft.length"
            :points="polygonPixels(polygon)"
            class="closed-polygon" />
        <polyline
            v-if="shownDraft.length"
            :points="
                polygonPixels(
                    shownCursor ? [...shownDraft, shownCursor] : shownDraft
                )
            "
            class="draft-polygon" />
        <circle
            v-for="(point, index) in shownDraft"
            :key="index"
            :cx="rect.left + (point.column / sourceWidth) * rect.width"
            :cy="rect.top + (point.row / sourceHeight) * rect.height"
            :r="index === 0 ? 5 : 3" />
    </svg>
    <div v-if="drawing" class="polygon-hint">
        {{
            polygonError ||
            "Click vertices; click the first point, double-click, or press Enter to close. Esc cancels; Backspace undoes."
        }}
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, nextTick, toRefs, onBeforeUnmount } from "vue";
import type { PolygonPoint } from "@nova/plugin-sdk";
import {
    MIN_POLYGON_VERTICES,
    MAX_POLYGON_VERTICES,
    POLYGON_CLOSE_RADIUS_PX,
    REPEATED_VERTEX_TOLERANCE
} from "@/constants/polygons";
import type { ImageDisplayRect } from "@/types/image-view";
import type { PolygonDraft } from "@/types/region";
import { validatePolygon } from "@/types/region";

const props = defineProps<{
    drawing: boolean;

    autoFocus?: boolean | undefined;

    preview?: PolygonDraft | undefined;

    polygon?: PolygonPoint[] | undefined;

    sourceWidth: number;

    sourceHeight: number;

    rect: ImageDisplayRect;

    viewport: HTMLDivElement | undefined;

    pointAt: (event: MouseEvent) => PolygonPoint | undefined;
}>();

const emit = defineEmits<{
    region: [points: PolygonPoint[]];

    cancelRegion: [];

    drawingChange: [];

    preview: [value: PolygonDraft | undefined];
}>();

const { sourceWidth, sourceHeight, rect, viewport } = toRefs(props);
const draft = ref<PolygonPoint[]>([]);
const cursor = ref<PolygonPoint>();
const polygonError = ref("");

const shownDraft = computed(
    () => props.preview?.points ?? (props.drawing ? draft.value : [])
);

const shownCursor = computed(() => {
    if (props.preview) {
        return props.preview.cursor;
    }
    if (props.drawing) {
        return cursor.value;
    }
    return undefined;
});

watch(
    [draft, cursor],
    () => {
        return emit(
            "preview",
            props.drawing && draft.value.length
                ? {
                      points: draft.value.map(point => ({ ...point })),
                      cursor: cursor.value ? { ...cursor.value } : undefined
                  }
                : undefined
        );
    },
    { deep: true }
);

watch(
    () => props.drawing,
    () => {
        draft.value = [];
        cursor.value = undefined;
        polygonError.value = "";
        emit("drawingChange");

        if (props.drawing && props.autoFocus !== false) {
            void nextTick(() => viewport.value?.focus({ preventScroll: true }));
        }
    }
);

/** Continue the shared draft when the user interacts with another linked image. */
function adoptPreview() {
    if (props.preview) {
        draft.value = props.preview.points.map(point => ({ ...point }));
    }
}

/**
 * Map source polygon vertices to the fitted SVG overlay coordinate system.
 *
 * @param points - Ordered points in the operation’s source coordinate system.
 * @returns Mapped source polygon vertices to the fitted SVG overlay coordinate
 * system.
 */
function polygonPixels(points: PolygonPoint[]) {
    return points
        .map(
            point =>
                `${rect.value.left + (point.column / sourceWidth.value) * rect.value.width},${rect.value.top + (point.row / sourceHeight.value) * rect.value.height}`
        )
        .join(" ");
}

/**
 * Append a source-coordinate polygon vertex or close the draft near its
 * first vertex.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function polygonClick(event: MouseEvent) {
    if (!props.drawing || event.detail > 1) {
        return;
    }

    adoptPreview();
    viewport.value?.focus({ preventScroll: true });

    const point = props.pointAt(event);

    if (!point) {
        return;
    }

    polygonError.value = "";

    const first = draft.value[0];

    if (
        draft.value.length >= MIN_POLYGON_VERTICES &&
        first &&
        Math.hypot(
            ((first.column - point.column) / sourceWidth.value) *
                rect.value.width,
            ((first.row - point.row) / sourceHeight.value) * rect.value.height
        ) <= POLYGON_CLOSE_RADIUS_PX
    ) {
        finishPolygon();

        return;
    }

    const last = draft.value.at(-1);

    if (
        last &&
        Math.hypot(last.row - point.row, last.column - point.column) <
            REPEATED_VERTEX_TOLERANCE
    ) {
        return;
    }

    if (draft.value.length === MAX_POLYGON_VERTICES) {
        polygonError.value = `Close the polygon or undo a vertex (maximum ${MAX_POLYGON_VERTICES}).`;

        return;
    }

    draft.value.push(point);
}

/**
 * Validate the closed polygon and emit it for region analysis; retain
 * validation errors inline.
 */
function finishPolygon() {
    if (!props.drawing) {
        return;
    }

    adoptPreview();
    try {
        const points = validatePolygon(
            draft.value,
            sourceWidth.value,
            sourceHeight.value
        );

        emit("region", points);
        draft.value = [];
        cursor.value = undefined;
    } catch (cause) {
        polygonError.value =
            cause instanceof Error ? cause.message : "Invalid polygon.";
    }
}

/**
 * Handle polygon confirmation, cancellation, and vertex undo shortcuts.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function polygonKeyboard(event: KeyboardEvent) {
    if (
        !props.drawing ||
        !["Enter", "Escape", "Backspace", "Delete"].includes(event.key)
    ) {
        return;
    }

    event.preventDefault();
    event.stopPropagation();
    adoptPreview();

    if (event.key === "Enter") {
        finishPolygon();
    } else if (event.key === "Escape") {
        emit("cancelRegion");
    } else {
        draft.value.pop();
        polygonError.value = "";
    }
}

/**
 * Update the draft edge preview using the viewport's source-coordinate mapper.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function movePointer(event: PointerEvent) {
    if (props.drawing) {
        adoptPreview();
        cursor.value = props.pointAt(event);
    }
}

/** Clear the temporary draft edge when the pointer leaves the viewport. */
function leavePointer() {
    cursor.value = undefined;
}

onBeforeUnmount(() => emit("preview", undefined));

defineExpose({
    polygonClick,
    finishPolygon,
    polygonKeyboard,
    movePointer,
    leavePointer
});
</script>

<style scoped>
.polygon-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}

.closed-polygon {
    fill: #26c6da28;
    stroke: #26c6da;
    stroke-width: 2;
}

.draft-polygon {
    fill: none;
    stroke: #ffca28;
    stroke-width: 2;
    stroke-dasharray: 5 3;
}

.polygon-overlay circle {
    fill: #ffca28;
    stroke: #111b27;
    stroke-width: 1;
}

.polygon-hint {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    padding: 5px 8px;
    background: #162330ed;
    color: white;
    font-size: 11px;
    pointer-events: none;
}
</style>
