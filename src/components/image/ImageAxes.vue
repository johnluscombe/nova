<template>
    <div
        class="image-axis axis-y"
        role="img"
        :aria-label="`Y axis: ${rowLabel}`">
        <svg class="axis-svg" aria-hidden="true">
            <title>{{ rowLabel }} · coordinates at pixel centers</title>
            <line x1="77" x2="77" :y1="rect.top" :y2="rect.top + rect.height" />
            <g v-for="tick in rowTicks" :key="tick.fraction">
                <line
                    x1="72"
                    x2="78"
                    :y1="rect.top + tick.fraction * rect.height"
                    :y2="rect.top + tick.fraction * rect.height" />
                <text
                    x="68"
                    :y="rect.top + tick.fraction * rect.height + 3"
                    text-anchor="end"
                    :textLength="
                        formatRowTick(tick.value).length > 7 ? 38 : undefined
                    "
                    lengthAdjust="spacingAndGlyphs">
                    {{ formatRowTick(tick.value) }}
                </text>
            </g>
            <text
                v-if="(options?.row?.length ?? 0) < 2"
                :transform="`translate(13,${rect.top + rect.height / 2}) rotate(-90)`"
                text-anchor="middle">
                {{ rowLabel }}
            </text>
        </svg>
        <div v-if="(options?.row?.length ?? 0) > 1" class="row-choice">
            <AxisChoiceButton
                :axis="axes.row"
                :label="rowLabel"
                :options="options!.row!"
                :selection="selection?.row"
                dimension="row"
                @select="emit('select', { dimension: 'row', id: $event })" />
        </div>
    </div>
    <div
        class="image-axis axis-x"
        role="img"
        :aria-label="`X axis: ${columnLabel}`">
        <svg class="axis-svg" aria-hidden="true">
            <title>{{ columnLabel }} · coordinates at pixel centers</title>
            <line :x1="rect.left" :x2="rect.left + rect.width" y1="1" y2="1" />
            <g v-for="(tick, index) in columnTicks" :key="tick.fraction">
                <line
                    :x1="rect.left + tick.fraction * rect.width"
                    :x2="rect.left + tick.fraction * rect.width"
                    y1="0"
                    y2="6" />
                <text
                    :x="rect.left + tick.fraction * rect.width"
                    y="19"
                    :text-anchor="
                        columnTicks.length === 1
                            ? 'middle'
                            : index === 0
                              ? 'start'
                              : index === columnTicks.length - 1
                                ? 'end'
                                : 'middle'
                    ">
                    {{ format(tick.value) }}
                </text>
            </g>
            <text
                v-if="(options?.column?.length ?? 0) < 2"
                :x="rect.left + rect.width / 2"
                y="40"
                text-anchor="middle">
                {{ columnLabel }}
            </text>
        </svg>
        <div
            v-if="(options?.column?.length ?? 0) > 1"
            class="column-choice"
            :style="{ left: `${rect.left}px`, width: `${rect.width}px` }">
            <AxisChoiceButton
                :axis="axes.column"
                :label="columnLabel"
                :options="options!.column!"
                :selection="selection?.column"
                dimension="column"
                @select="emit('select', { dimension: 'column', id: $event })" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { AxisOption, AxisSelection, ImageAxes } from "@nova/plugin-sdk";
import AxisChoiceButton from "./AxisChoiceButton.vue";
import { axisTicks } from "@/types/axes";

const props = defineProps<{
    axes: ImageAxes;

    options?: { row?: AxisOption[]; column?: AxisOption[] } | undefined;

    selection?: AxisSelection | undefined;

    width: number;

    height: number;

    rect: {
        left: number;

        top: number;

        width: number;

        height: number;
    };
}>();

const emit = defineEmits<{
    select: [choice: { dimension: "row" | "column"; id: string }];
}>();

const rowLabel = computed(
    () => `${props.axes.row.label} (${props.axes.row.unit})`
);

const columnLabel = computed(
    () => `${props.axes.column.label} (${props.axes.column.unit})`
);

const rowTicks = computed(() =>
    axisTicks(props.axes.row, props.height, props.rect.height)
);

const columnTicks = computed(() =>
    axisTicks(props.axes.column, props.width, props.rect.width)
);

/**
 * Keep Y ticks within the title gutter, retaining small nonzero values.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Retained Y ticks within the title gutter, retaining small nonzero
 * values.
 */
function formatRowTick(value: number) {
    if (value !== 0 && Math.abs(value) < 0.001) {
        return value.toExponential(1).replace("e+", "e");
    }
    for (let decimals = 3; decimals >= 0; decimals--) {
        const label = Number(value.toFixed(decimals)).toString();
        if (label.length <= 7) {
            return label;
        }
    }
    // Preserve whole map coordinates; SVG constrains their rendered width.
    return Number(value.toFixed(0)).toString();
}

/**
 * Format an axis tick to a compact, readable numerical label.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Formatted an axis tick to a compact, readable numerical label.
 */
function format(value: number) {
    // Absolute map coordinates need more precision than scene-relative offsets.
    return Number(value.toPrecision(10)).toString();
}
</script>

<style scoped>
.image-axis {
    position: relative;
    min-width: 0;
    min-height: 0;
    color: #d9e7f5;
    pointer-events: none;
}

.axis-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

.row-choice {
    position: absolute;
    left: 0;
    top: 0;
    width: 26px;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    writing-mode: sideways-lr;
}

.column-choice {
    position: absolute;
    bottom: 0;
    height: 25px;
    text-align: center;
}

.axis-y {
    grid-column: 1;
    grid-row: 1;
    width: 78px;
    height: 100%;
}

.axis-x {
    grid-column: 3;
    grid-row: 3;
    width: 100%;
    height: 50px;
}

line {
    stroke: #91a5ba;
    stroke-width: 1;
}

text {
    fill: currentColor;
    font: 10px sans-serif;
}
</style>
