<template>
    <fieldset class="import-axis">
        <legend>
            {{ axis === "row" ? "Row coordinates" : "Column coordinates" }}
        </legend>
        <q-input
            v-model="label"
            dense
            outlined
            :label="`${caption} label`"
            maxlength="100"
            :disable="busy" />
        <q-select
            v-model="unit"
            dense
            outlined
            :options="units"
            :label="`${caption} units`"
            :disable="busy" />
        <q-input
            v-model.number="origin"
            dense
            outlined
            type="number"
            :label="`${caption} origin`"
            :disable="busy" />
        <q-input
            v-model.number="spacing"
            dense
            outlined
            type="number"
            :label="`${caption} spacing`"
            :disable="busy" />
        <q-select
            v-if="coordinates.length"
            v-model="dataset"
            dense
            outlined
            emit-value
            map-options
            clearable
            :options="coordinates"
            :label="`${caption} coordinate array`"
            :disable="busy" />
    </fieldset>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { DataImportConfiguration } from "@/types/data-import";

const props = defineProps<{
    axis: "row" | "column";
    busy: boolean;
    coordinates: { label: string; value: string }[];
}>();

const config = defineModel<DataImportConfiguration>({ required: true });

const units = ["pixel", "m", "s", "Hz", "degree"];

const caption = computed(() => (props.axis === "row" ? "Row" : "Column"));

const label = computed({
    get: () =>
        props.axis === "row" ? config.value.rowLabel : config.value.columnLabel,
    set: value => {
        if (props.axis === "row") {
            config.value.rowLabel = value;
        } else {
            config.value.columnLabel = value;
        }
    }
});

const unit = computed({
    get: () =>
        props.axis === "row" ? config.value.rowUnit : config.value.columnUnit,
    set: value => {
        if (props.axis === "row") {
            config.value.rowUnit = value;
        } else {
            config.value.columnUnit = value;
        }
    }
});

const origin = computed({
    get: () => {
        if (props.axis === "row") {
            return config.value.rowOrigin;
        }
        return config.value.columnOrigin;
    },
    set: value => {
        if (props.axis === "row") {
            config.value.rowOrigin = value;
        } else {
            config.value.columnOrigin = value;
        }
    }
});

const spacing = computed({
    get: () => {
        if (props.axis === "row") {
            return config.value.rowSpacing;
        }
        return config.value.columnSpacing;
    },
    set: value => {
        if (props.axis === "row") {
            config.value.rowSpacing = value;
        } else {
            config.value.columnSpacing = value;
        }
    }
});

const dataset = computed({
    get: () => {
        if (props.axis === "row") {
            return config.value.rowCoordinates;
        }
        return config.value.columnCoordinates;
    },
    set: value => {
        if (props.axis === "row") {
            config.value.rowCoordinates = value ?? "";
        } else {
            config.value.columnCoordinates = value ?? "";
        }
    }
});
</script>

<style scoped>
.import-axis {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    border: 1px solid #54616b;
    border-radius: 4px;
    margin: 0;
    padding: 12px;
}
legend {
    padding: 0 4px;
}
</style>
