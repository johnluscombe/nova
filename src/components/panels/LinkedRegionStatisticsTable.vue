<template>
    <div class="linked-region-comparison">
        <table aria-label="Linked region statistics">
            <caption>Linked region statistics</caption>
            <thead>
                <tr>
                    <th>Image</th>
                    <th>Quantity</th>
                    <th>Samples</th>
                    <th v-for="column in columns" :key="column">
                        {{ column }}
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="widget in widgets" :key="widget.id">
                    <th scope="row">{{ widget.image.name }}</th>
                    <td
                        v-if="widget.regionBusy"
                        :colspan="columns.length + 2"
                        role="status">
                        Loading statistics…
                    </td>
                    <td
                        v-else-if="widget.regionError"
                        :colspan="columns.length + 2">
                        {{ widget.regionError }}
                    </td>
                    <template v-else>
                        <td>
                            {{
                                widget.regionResult?.valueLabel ?? "Unavailable"
                            }}
                        </td>
                        <td>
                            {{ widget.regionResult?.sampleCount ?? "—"
                            }}{{
                                widget.regionResult?.sampled ? " (sampled)" : ""
                            }}
                        </td>
                        <td v-for="column in columns" :key="column">
                            {{
                                format(widget.regionResult?.statistics[column])
                            }}
                        </td>
                    </template>
                </tr>
            </tbody>
        </table>
        <p>
            Regions match relative image coordinates; images are not
            geographically registered. Quantities and units are shown per image.
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { visibleStatistics } from "@/composables/useSettings";
import type { ImageWindow } from "@/types/image-window";

/** Compare matching linked selections while retaining each source's quantity, sampling, and read errors. */
const props = defineProps<{ widgets: ImageWindow[] }>();

const columns = computed(() => [
    ...new Set(
        props.widgets.flatMap(widget =>
            Object.keys(
                visibleStatistics(widget.regionResult?.statistics ?? {})
            )
        )
    )
]);

/**
 * Present scalar percentile values consistently with the individual statistics
 * pane.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Present scalar percentile values consistently with the individual
 * statistics pane.
 */
function format(value: string | number | boolean | null | undefined) {
    if (typeof value === "number") {
        return Number(value.toPrecision(7));
    }
    return value ?? "—";
}
</script>

<style scoped>
.linked-region-comparison {
    overflow-x: auto;
    margin-block: 8px;
}

table {
    width: 100%;
    border-collapse: collapse;
    white-space: nowrap;
}

caption {
    text-align: left;
    font-weight: 600;
    padding-block: 4px;
}

th,
td {
    text-align: left;
    padding: 4px 10px;
    border-bottom: 1px solid var(--nova-border);
}

p {
    font-size: 11px;
    white-space: normal;
    margin-block: 6px;
}
</style>
