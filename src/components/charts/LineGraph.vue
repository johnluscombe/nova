<template>
    <div class="line-graph">
        <svg
            :viewBox="`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`"
            role="img"
            :aria-label="`${data.valueLabel} by ${data.positionLabel}`">
            <rect :width="GRAPH_WIDTH" :height="GRAPH_HEIGHT" fill="#f8fafc" />
            <template v-for="tick in ticks" :key="tick">
                <line
                    :x1="PLOT_LEFT"
                    :x2="PLOT_RIGHT"
                    :y1="PLOT_BOTTOM - tick * PLOT_HEIGHT"
                    :y2="PLOT_BOTTOM - tick * PLOT_HEIGHT"
                    stroke="#dce3eb" />
                <text
                    :x="Y_TICK_LABEL_X"
                    :y="
                        PLOT_BOTTOM +
                        Y_TICK_BASELINE_OFFSET -
                        tick * PLOT_HEIGHT
                    "
                    text-anchor="end">
                    {{ format(low + tick * (high - low)) }}
                </text>
                <text
                    :x="PLOT_LEFT + tick * PLOT_WIDTH"
                    :y="X_TICK_LABEL_Y"
                    text-anchor="middle">
                    {{ format(start + tick * (end - start)) }}
                </text>
            </template>
            <template v-for="(series, index) in traces" :key="index">
                <path
                    :d="seriesPath(series.data)"
                    fill="none"
                    :stroke="colors[index % colors.length]"
                    stroke-width="1.7"
                    :stroke-dasharray="
                        index >= colors.length ? '6 3' : undefined
                    "
                    :data-series="series.name">
                    <title>{{ series.name }}</title>
                </path>
                <circle
                    v-if="
                        series.data.points.length === 1 &&
                        series.data.points[0]?.value !== null
                    "
                    :cx="pointX(series.data.points[0]!.position)"
                    :cy="pointY(series.data.points[0]!.value!)"
                    r="3"
                    :fill="colors[index % colors.length]" />
            </template>
            <text :x="X_AXIS_LABEL_X" :y="X_AXIS_LABEL_Y" text-anchor="middle">
                {{ data.positionLabel }}
            </text>
            <text
                :transform="`translate(${Y_AXIS_LABEL_X},${Y_AXIS_LABEL_Y}) rotate(-90)`"
                text-anchor="middle">
                {{ data.valueLabel }}
            </text>
        </svg>
        <ul v-if="data.series" class="series-legend" aria-label="Slice series">
            <li v-for="(series, index) in traces" :key="index">
                <span
                    class="series-swatch"
                    :style="{
                        borderColor: colors[index % colors.length],
                        borderStyle: index >= colors.length ? 'dashed' : 'solid'
                    }"></span>
                {{ series.name }} · {{ series.data.valueLabel }} ·
                {{ series.data.points.length }} samples
            </li>
        </ul>
        <span v-if="data.comparisonNote" class="graph-note">
            {{ data.comparisonNote }}
        </span>
        <span v-if="!values.length" class="graph-note">
            No finite values in this slice.
        </span>
        <span class="graph-note">
            {{ sampleCount }} samples · gaps indicate invalid or transparent
            pixels
        </span>
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { SliceData } from "@nova/plugin-sdk";

/** Fixed SVG coordinate system; template ticks and sample paths share these bounds. */
const GRAPH_WIDTH = 640;
const GRAPH_HEIGHT = 320;
const PLOT_LEFT = 78;
const PLOT_RIGHT = 615;
const PLOT_TOP = 35;
const PLOT_BOTTOM = 270;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const Y_TICK_LABEL_X = 70;
const Y_TICK_BASELINE_OFFSET = 4;
const X_TICK_LABEL_Y = 288;
const X_AXIS_LABEL_X = 345;
const X_AXIS_LABEL_Y = 312;
const Y_AXIS_LABEL_X = 16;
const Y_AXIS_LABEL_Y = 155;
const AXIS_LABEL_PRECISION = 4;

const props = defineProps<{ data: SliceData }>();

const ticks = [0, 0.25, 0.5, 0.75, 1];

const colors = [
    "#1976d2",
    "#d1495b",
    "#15805d",
    "#8b5cf6",
    "#b36b00",
    "#007f86"
];

const traces = computed(
    () => props.data.series ?? [{ name: "", data: props.data }]
);

const sampleCount = computed(() =>
    traces.value.reduce((count, series) => count + series.data.points.length, 0)
);

const values = computed(() =>
    traces.value.flatMap(series =>
        series.data.points.flatMap(point => {
            if (point.value !== null && Number.isFinite(point.value)) {
                return [point.value];
            }
            return [];
        })
    )
);

const positions = computed(() =>
    traces.value.flatMap(series =>
        series.data.points.map(point => point.position).filter(Number.isFinite)
    )
);

const low = computed(() =>
    values.value.reduce(
        (min, value) => Math.min(min, value),
        values.value[0] ?? 0
    )
);

const high = computed(() =>
    values.value.reduce(
        (max, value) => Math.max(max, value),
        values.value[0] ?? 1
    )
);

const start = computed(() =>
    positions.value.reduce(
        (min, value) => Math.min(min, value),
        positions.value[0] ?? 0
    )
);

const end = computed(() =>
    positions.value.reduce(
        (max, value) => Math.max(max, value),
        positions.value[0] ?? 1
    )
);

/**
 * Map source coordinates onto the common graph bounds.
 *
 * @param position - Position in the operation’s source or viewport
 * coordinates.
 * @returns Mapped source coordinates onto the common graph bounds.
 */
function pointX(position: number) {
    return (
        PLOT_LEFT +
        ((position - start.value) / (end.value - start.value || 1)) * PLOT_WIDTH
    );
}

/**
 * Keep constant-valued slices centered on the plot.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Retained constant-valued slices centered on the plot.
 */
function pointY(value: number) {
    if (high.value === low.value) {
        return (PLOT_TOP + PLOT_BOTTOM) / 2;
    }
    return (
        PLOT_BOTTOM -
        ((value - low.value) / (high.value - low.value)) * PLOT_HEIGHT
    );
}

/**
 * Plot each labelled source independently, preserving gaps in invalid data.
 *
 * @param data - Original payload or numerical data before display conversion.
 * @returns Plot each labelled source independently, preserving gaps in invalid
 * data.
 */
function seriesPath(data: SliceData) {
    let move = true;
    return data.points
        .map(point => {
            if (
                point.value === null ||
                !Number.isFinite(point.value) ||
                !Number.isFinite(point.position)
            ) {
                move = true;
                return "";
            }
            const command = `${move ? "M" : "L"}${pointX(point.position)},${pointY(point.value)}`;
            move = false;
            return command;
        })
        .join(" ");
}

/**
 * Format finite graph coordinates compactly while retaining useful
 * precision.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Formatted finite graph coordinates compactly while retaining useful
 * precision.
 */
function format(value: number) {
    return Number(value.toPrecision(AXIS_LABEL_PRECISION)).toString();
}
</script>

<style scoped>
.line-graph {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--nova-panel);
    color: var(--nova-text);
}

svg {
    width: 100%;
    flex: 1;
    min-height: 0;
}

text {
    font: 11px sans-serif;
    fill: var(--nova-text);
}

.series-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    list-style: none;
    margin: 0;
    padding: 6px 12px;
    max-height: 90px;
    overflow: auto;
    font-size: 11px;
}

.series-legend li {
    display: flex;
    align-items: center;
    gap: 6px;
}

.series-swatch {
    width: 20px;
    border-top-width: 2px;
    flex-shrink: 0;
}

.graph-note {
    font-size: 10px;
    text-align: center;
    padding: 3px;
}
</style>
