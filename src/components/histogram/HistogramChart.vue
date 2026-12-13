<template>
    <figure class="histogram-chart">
        <svg
            v-if="data.sampleCount"
            viewBox="0 0 640 300"
            role="img"
            :aria-label="`Histogram of ${name} (${data.valueLabel})`">
            <line x1="70" x2="620" y1="250" y2="250" stroke="currentColor" />
            <template v-for="tick in [0, 0.5, 1]" :key="tick">
                <line
                    x1="70"
                    x2="620"
                    :y1="250 - tick * 220"
                    :y2="250 - tick * 220"
                    stroke="currentColor"
                    opacity="0.15" />
                <text x="62" :y="254 - tick * 220" text-anchor="end">
                    {{ format(tick * maximum) }}{{ percent ? "%" : "" }}
                </text>
            </template>
            <rect
                v-for="(count, index) in values"
                :key="index"
                :x="70 + (index * 550) / values.length"
                :y="250 - (count / maximum) * 220"
                :width="Math.max(1, 550 / values.length - 0.5)"
                :height="(count / maximum) * 220"
                fill="#1976d2"
                :data-bin="index">
                <title>
                    {{ format(data.edges[index]!) }} –
                    {{ format(data.edges[index + 1]!) }}:
                    {{ data.counts[index] }} samples
                </title>
            </rect>
            <text x="70" y="270">{{ format(data.edges[0]!) }}</text>
            <text x="620" y="270" text-anchor="end">
                {{ format(data.edges.at(-1)!) }}
            </text>
            <text x="345" y="293" text-anchor="middle">
                {{ data.valueLabel }}
            </text>
            <text
                transform="translate(15,140) rotate(-90)"
                text-anchor="middle">
                {{ percent ? "Samples (%)" : "Sample count" }}
            </text>
        </svg>
        <p v-else>No finite samples in this selection.</p>
        <figcaption>
            <span>
                {{ data.sampleCount.toLocaleString() }} finite
                {{ data.origin }} samples{{ data.sampled ? " (sampled)" : "" }}
            </span>
            <span>· {{ data.counts.length }} bins</span>
        </figcaption>
    </figure>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { HistogramData } from "@/types/histogram";

/** Draw actual bin counts or percentages; invalid and transparent samples do not contribute. */
const props = defineProps<{
    data: HistogramData;
    name: string;
    percent: boolean;
}>();

const values = computed(() =>
    props.data.counts.map(count =>
        props.percent ? (count / (props.data.sampleCount || 1)) * 100 : count
    )
);

const maximum = computed(() => Math.max(1, ...values.value));

/**
 * Keep axis labels compact while leaving full bin boundaries available in
 * tooltips.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Retained axis labels compact while leaving full bin boundaries
 * available in tooltips.
 */
function format(value: number) {
    return Number(value.toPrecision(5)).toString();
}
</script>

<style scoped>
.histogram-chart {
    margin: 0;
}

svg {
    width: 100%;
    display: block;
    color: var(--nova-text);
}

text {
    font: 11px sans-serif;
    fill: currentColor;
}

figcaption,
p {
    text-align: center;
    font-size: 12px;
    padding: 8px;
}
</style>
