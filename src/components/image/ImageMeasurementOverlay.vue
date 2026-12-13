<template>
    <div
        ref="surface"
        class="measurement-overlay"
        tabindex="0"
        aria-label="Image measurement tool"
        @click.stop="click"
        @dblclick.stop.prevent="finish"
        @keydown.stop="keyboard"
        @pointerdown.stop>
        <svg aria-label="Measurement geometry">
            <polygon
                v-if="tool === 'area' && finished"
                :points="pixels"
                class="measurement-area" />
            <polyline v-else :points="pixels" />
            <circle
                v-for="(point, index) in points"
                :key="index"
                :cx="rect.left + (point.column / sourceWidth) * rect.width"
                :cy="rect.top + (point.row / sourceHeight) * rect.height"
                r="4" />
        </svg>
        <div
            class="measurement-readout"
            role="status"
            @click.stop
            @dblclick.stop>
            <strong>
                {{ measurementLabel }}
            </strong>
            <span v-if="result && finished" class="measurement-value">
                {{
                    result.value.toLocaleString(undefined, {
                        maximumFractionDigits: 3
                    })
                }}
                {{ result.unit }}
            </span>
            <span>{{ error || hint }}</span>
            <small v-if="!metric">
                Source pixel grid; physical distance is unavailable for these
                axes.
            </small>
            <small v-else>Image-grid measurement using axis spacing.</small>
            <div>
                <q-btn
                    flat
                    dense
                    no-caps
                    label="Clear measurement"
                    @click="clear" />
                <q-btn
                    flat
                    dense
                    no-caps
                    label="Close measurement"
                    @click="$emit('close')" />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import type { PolygonPoint, ImageAxes } from "@nova/plugin-sdk";
import {
    MIN_POLYGON_VERTICES,
    MAX_POLYGON_VERTICES,
    POLYGON_CLOSE_RADIUS_PX,
    REPEATED_VERTEX_TOLERANCE
} from "@/constants/polygons";
import type { ImageDisplayRect } from "@/types/image-view";
import type { MeasurementTool } from "@/types/measurement";
import { validatePolygon } from "@/types/region";
import { measureImage } from "@/utils/measurement";

const props = defineProps<{
    tool: MeasurementTool;

    axes?: ImageAxes | undefined;

    sourceWidth: number;

    sourceHeight: number;

    rect: ImageDisplayRect;

    pointAt: (event: MouseEvent) => PolygonPoint | undefined;
}>();

const emit = defineEmits<{ close: [] }>();

const surface = ref<HTMLDivElement>();
const points = ref<PolygonPoint[]>([]);
const finished = ref(false);
const error = ref("");

const MEASUREMENT_LABELS: Record<MeasurementTool, string> = {
    distance: "Distance",
    angle: "Angle",
    area: "Area"
};

const measurementLabel = computed(() => MEASUREMENT_LABELS[props.tool]);

const metric = computed(
    () => props.axes?.row.unit === "m" && props.axes.column.unit === "m"
);

const result = computed(() =>
    measureImage(props.tool, points.value, props.axes)
);

const pixels = computed(() =>
    points.value
        .map(
            point =>
                `${props.rect.left + (point.column / props.sourceWidth) * props.rect.width},${props.rect.top + (point.row / props.sourceHeight) * props.rect.height}`
        )
        .join(" ")
);

const hint = computed(() => {
    if (finished.value) {
        return "Click to start another measurement.";
    }
    if (props.tool === "distance") {
        return "Click two endpoints. Esc closes; Backspace undoes.";
    }
    if (props.tool === "angle") {
        return "Click an endpoint, the vertex, then the other endpoint.";
    }
    return "Click vertices; Enter, double-click, or click the first vertex to close. Backspace undoes.";
});

watch(() => props.tool, clear);

/** Clear source-space geometry while retaining the selected tool. */
function clear() {
    points.value = [];
    finished.value = false;
    error.value = "";
    void nextTick(() => surface.value?.focus({ preventScroll: true }));
}

/**
 * Add a source-coordinate point, completing fixed-length measurements
 * automatically.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function click(event: MouseEvent) {
    if (event.detail > 1) {
        return;
    }
    surface.value?.focus({ preventScroll: true });
    const point = props.pointAt(event);
    if (!point) {
        return;
    }
    if (finished.value) {
        clear();
    }
    error.value = "";
    const first = points.value[0];
    if (
        props.tool === "area" &&
        points.value.length >= MIN_POLYGON_VERTICES &&
        first &&
        Math.hypot(
            ((first.column - point.column) / props.sourceWidth) *
                props.rect.width,
            ((first.row - point.row) / props.sourceHeight) * props.rect.height
        ) <= POLYGON_CLOSE_RADIUS_PX
    ) {
        finish();
        return;
    }
    const last = points.value.at(-1);
    if (
        last &&
        Math.hypot(last.column - point.column, last.row - point.row) <
            REPEATED_VERTEX_TOLERANCE
    ) {
        return;
    }
    if (points.value.length >= MAX_POLYGON_VERTICES) {
        error.value = `Maximum ${MAX_POLYGON_VERTICES} vertices. Close the shape or undo a vertex.`;
        return;
    }
    points.value.push(point);
    if (
        points.value.length ===
        (props.tool === "distance" ? 2 : props.tool === "angle" ? 3 : -1)
    ) {
        finish();
    }
}

/** Validate area geometry and retain the completed measurement. */
function finish() {
    if (finished.value) {
        return;
    }
    try {
        if (props.tool === "area") {
            validatePolygon(
                points.value,
                props.sourceWidth,
                props.sourceHeight
            );
        }
        if (!result.value) {
            error.value = "Choose distinct points to complete the measurement.";
            return;
        }
        finished.value = true;
        error.value = "";
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause);
    }
}

/**
 * Complete, undo, or exit the current measurement with the keyboard.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function keyboard(event: KeyboardEvent) {
    if (event.key === "Escape") {
        event.preventDefault();
        emit("close");
    }
    if (event.key === "Enter") {
        event.preventDefault();
        finish();
    }
    if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        points.value.pop();
        finished.value = false;
        error.value = "";
    }
}

onMounted(clear);
</script>

<style scoped>
.measurement-overlay {
    position: absolute;
    inset: 0;
    z-index: 8;
    cursor: crosshair;
    outline: none;
}

svg {
    width: 100%;
    height: 100%;
    pointer-events: none;
}

polyline,
polygon,
circle {
    fill: none;
    stroke: #ffde59;
    stroke-width: 2;
    filter: drop-shadow(0 1px 1px #000);
}

circle {
    fill: #ffde59;
}

.measurement-area {
    fill: #ffde5930;
}

.measurement-readout {
    position: absolute;
    bottom: 8px;
    left: 8px;
    max-width: calc(100% - 16px);
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    border-radius: 6px;
    background: #18212fed;
    color: white;
    cursor: default;
    font-size: 12px;
}
</style>
