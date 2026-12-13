<template>
    <q-dialog :model-value="!!request" persistent>
        <q-card
            class="nova-dialog-card data-import-dialog"
            role="dialog"
            aria-label="Data Import">
            <q-card-section class="text-h6">Data Import</q-card-section>
            <q-card-section class="nova-dialog-body">
                <div class="source-name">{{ request?.filePath }}</div>
                <div v-if="working" role="status" class="q-my-sm">
                    <q-spinner size="18px" />
                    {{ working }}
                </div>
                <q-banner
                    v-if="error"
                    class="bg-negative text-white q-my-sm"
                    role="alert">
                    {{ error }}
                </q-banner>
                <p
                    v-for="note in inspection?.notes ?? []"
                    :key="note"
                    class="import-note">
                    {{ note }}
                </p>
                <div v-if="inspection" class="import-columns">
                    <div class="import-fields">
                        <q-select
                            v-if="
                                config.format !== 'raw' &&
                                config.format !== 'csv'
                            "
                            v-model="config.dataset"
                            outlined
                            dense
                            emit-value
                            map-options
                            :options="datasetOptions"
                            use-input
                            input-debounce="0"
                            @filter="filterDatasets"
                            label="Array or dataset"
                            :disable="!!working"
                            @update:model-value="selectDataset" />
                        <template v-if="config.format === 'raw'">
                            <div class="import-grid">
                                <q-input
                                    v-model.number="rawRows"
                                    outlined
                                    dense
                                    type="number"
                                    label="Rows"
                                    :disable="!!working" />
                                <q-input
                                    v-model.number="rawColumns"
                                    outlined
                                    dense
                                    type="number"
                                    label="Columns"
                                    :disable="!!working" />
                                <q-input
                                    v-model.number="rawBands"
                                    outlined
                                    dense
                                    type="number"
                                    label="Bands"
                                    :disable="!!working" />
                                <q-select
                                    v-model="rawLayout"
                                    outlined
                                    dense
                                    :options="['BSQ', 'BIL', 'BIP']"
                                    label="Band layout"
                                    :disable="!!working" />
                                <q-select
                                    v-model="config.dtype"
                                    outlined
                                    dense
                                    :options="rawTypes"
                                    label="Sample type"
                                    :disable="!!working" />
                                <q-select
                                    v-model="config.byteOrder"
                                    outlined
                                    dense
                                    :options="['little', 'big']"
                                    label="Byte order"
                                    :disable="!!working" />
                                <q-input
                                    v-model.number="config.offset"
                                    outlined
                                    dense
                                    type="number"
                                    label="Header offset (bytes)"
                                    :disable="!!working" />
                            </div>
                        </template>
                        <template v-if="config.format === 'csv'">
                            <div class="import-grid">
                                <q-select
                                    v-model="config.delimiter"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="separators"
                                    label="Separator"
                                    :disable="!!working" />
                                <q-input
                                    v-model.number="config.headerRows"
                                    outlined
                                    dense
                                    type="number"
                                    label="Header rows"
                                    :disable="!!working" />
                                <q-select
                                    v-model="config.csvLayout"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="[
                                        {
                                            label: 'Numeric matrix',
                                            value: 'matrix'
                                        },
                                        {
                                            label: 'Value column',
                                            value: 'columns'
                                        }
                                    ]"
                                    label="CSV layout"
                                    :disable="!!working" />
                                <q-select
                                    v-model="config.dtype"
                                    outlined
                                    dense
                                    :options="['float64', 'complex128']"
                                    label="CSV sample type"
                                    :disable="!!working" />
                                <q-select
                                    v-if="config.csvLayout === 'columns'"
                                    v-model="config.valueColumn"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="csvColumns"
                                    label="Value column"
                                    :disable="!!working" />
                                <q-select
                                    v-if="config.csvLayout === 'columns'"
                                    v-model="config.xColumn"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="[
                                        { label: 'Pixel indices', value: -1 },
                                        ...csvColumns
                                    ]"
                                    label="Coordinate column"
                                    :disable="!!working" />
                            </div>
                            <q-btn
                                flat
                                label="Read CSV settings"
                                :disable="!!working"
                                @click="readCsv" />
                        </template>
                        <template v-if="hasDataset">
                            <div class="source-shape">
                                Source shape:
                                {{ config.shape.join(" × ") || "Scalar" }}
                            </div>
                            <div class="import-grid">
                                <q-select
                                    v-model="config.rowAxis"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="dimensionOptions"
                                    label="Row dimension"
                                    :disable="!!working" />
                                <q-select
                                    v-model="config.columnAxis"
                                    outlined
                                    dense
                                    emit-value
                                    map-options
                                    :options="dimensionOptions"
                                    label="Column dimension"
                                    :disable="!!working" />
                            </div>
                            <q-input
                                v-for="axis in sliceDimensions"
                                :key="axis"
                                v-model.number="config.indices[axis]"
                                outlined
                                dense
                                type="number"
                                :label="`Dimension ${axis} index (0–${config.shape[axis]! - 1})`"
                                :disable="!!working" />
                            <p class="import-note">
                                One-dimensional data opens as a one-row image.
                                Use Slice to open its line graph. Complex data
                                initially shows amplitude; Scaling offers real,
                                imaginary, phase, and power views.
                            </p>
                            <ImportAxisFields
                                v-model="config"
                                axis="row"
                                :busy="!!working"
                                :coordinates="
                                    coordinateOptions(config.rowAxis)
                                " />
                            <ImportAxisFields
                                v-model="config"
                                axis="column"
                                :busy="!!working"
                                :coordinates="
                                    coordinateOptions(config.columnAxis)
                                " />
                        </template>
                    </div>
                    <div class="import-preview">
                        <template v-if="preview">
                            <img
                                :src="preview.previewDataUrl"
                                alt="Data import preview" />
                            <p>
                                {{ preview.width }} × {{ preview.height }} ·
                                {{ preview.dtype }}
                            </p>
                            <div class="preview-values">
                                <table aria-label="Source value preview">
                                    <tbody>
                                        <tr
                                            v-for="(
                                                row, index
                                            ) in preview.values"
                                            :key="index">
                                            <td
                                                v-for="(value, column) in row"
                                                :key="column">
                                                {{
                                                    value === null ? "—" : value
                                                }}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                            <p class="import-note">
                                Preview uses a sampled amplitude/intensity
                                stretch. Readouts above are the original leading
                                source values.
                            </p>
                        </template>
                        <p v-else>
                            Choose the layout and select Preview to validate
                            source values before opening.
                        </p>
                    </div>
                </div>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn flat label="Cancel" @click="cancel" />
                <q-btn
                    flat
                    label="Preview"
                    :disable="!!working || !hasDataset"
                    @click="makePreview" />
                <q-btn
                    color="primary"
                    label="Open Data"
                    :disable="
                        !!working ||
                        !preview ||
                        validated !== JSON.stringify(config)
                    "
                    @click="accept" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ImportAxisFields from "./ImportAxisFields.vue";
import {
    defaultImportConfiguration,
    isDataImportConfiguration,
    type DataImportConfiguration,
    type DataImportInspection,
    type DataImportPreview,
    type DataImportRequest
} from "@/types/data-import";

const request = ref<DataImportRequest | null>(null);
const inspection = ref<DataImportInspection | null>(null);
const config = ref(defaultImportConfiguration(""));
const preview = ref<DataImportPreview | null>(null);
const working = ref("");
const error = ref("");
const validated = ref("");
const rawRows = ref(1);
const rawColumns = ref(1);
const rawBands = ref(1);
const rawLayout = ref("BSQ");

const rawTypes = [
    "uint8",
    "int8",
    "uint16",
    "int16",
    "uint32",
    "int32",
    "uint64",
    "int64",
    "float16",
    "float32",
    "float64",
    "complex64",
    "complex128"
];

const separators = [
    { label: "Auto detect", value: "auto" },
    { label: "Comma", value: "," },
    { label: "Tab", value: "\t" },
    { label: "Semicolon", value: ";" },
    { label: "Space", value: " " },
    { label: "Pipe", value: "|" }
];

let unsubscribe: (() => void) | undefined;
const datasetFilter = ref("");

const csvColumns = computed(() =>
    (inspection.value?.columns ?? []).map((label, value) => ({
        label: `${value}: ${label}`,
        value
    }))
);

const datasetOptions = computed(() =>
    (inspection.value?.datasets ?? [])
        .filter(item => item.name.toLowerCase().includes(datasetFilter.value))
        .map(item => ({
            label: `${item.name} · ${item.shape.join(" × ") || "scalar"} · ${item.dtype}${item.supported ? "" : " (unsupported)"}`,
            value: item.name,
            disable: !item.supported
        }))
);

const hasDataset = computed(
    () =>
        !!inspection.value &&
        (config.value.format === "raw" ||
            !!inspection.value.datasets.find(
                item => item.name === config.value.dataset && item.supported
            ))
);

const dimensionOptions = computed(() => [
    { label: "Single virtual dimension", value: -1 },
    ...config.value.shape.map((size, axis) => ({
        label: `Dimension ${axis} (${size})`,
        value: axis
    }))
]);

const sliceDimensions = computed(() =>
    config.value.shape
        .map((_, axis) => axis)
        .filter(
            axis =>
                axis !== config.value.rowAxis &&
                axis !== config.value.columnAxis
        )
);

watch([rawRows, rawColumns, rawBands, rawLayout], updateRawShape);

watch(
    config,
    () => {
        preview.value = null;
        validated.value = "";
    },
    { deep: true }
);

/**
 * Search large dataset hierarchies without changing the selected source.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param update - Callback applying the filtered choices or updated state.
 */
function filterDatasets(value: string, update: (callback: () => void) => void) {
    update(() => {
        datasetFilter.value = value.toLowerCase();
    });
}

/**
 * Offer only vectors with the selected display dimension's length.
 *
 * @param axis - Source dimension or coordinate mapping being selected.
 * @returns Offer only vectors with the selected display dimension's length.
 */
function coordinateOptions(axis: number) {
    return (inspection.value?.datasets ?? [])
        .filter(
            item =>
                config.value.format !== "raw" &&
                config.value.format !== "csv" &&
                item.supported &&
                item.shape.filter(size => size > 1).length <= 1 &&
                item.shape.reduce((total, size) => total * size, 1) ===
                    (axis < 0 ? 1 : config.value.shape[axis])
        )
        .map(item => ({ label: item.name, value: item.name }));
}

/** Reset the image plane when a different dataset or CSV layout is selected. */
function selectDataset() {
    const item = inspection.value?.datasets.find(
        item => item.name === config.value.dataset
    );
    if (!item) {
        return;
    }
    config.value.shape = [...item.shape];
    config.value.indices = item.shape.map(() => 0);
    config.value.rowAxis = item.shape.length >= 2 ? item.shape.length - 2 : -1;
    config.value.columnAxis = item.shape.length ? item.shape.length - 1 : -1;
    config.value.rowCoordinates = "";
    config.value.columnCoordinates = "";
}

/**
 * Read headers independently of the import queue so the dialog stays
 * responsive.
 *
 * @param options - Operation settings, including any optional limits and
 * callbacks.
 */
async function inspect(options?: unknown) {
    if (!request.value) {
        return;
    }
    const id = request.value.id;
    working.value = "Inspecting source…";
    error.value = "";
    try {
        const result = (await window.images!.inspectDataImport(
            id,
            options
        )) as DataImportInspection;
        if (request.value?.id !== id) {
            return;
        }
        inspection.value = result;
        Object.assign(config.value, result.defaults, { format: result.format });
        const selected = result.datasets.find(item => item.supported);
        config.value.dataset = selected?.name ?? "";
        if (result.format === "raw") {
            rawRows.value = 1;
            rawColumns.value = result.defaults.shape?.[1] ?? 1;
            rawBands.value = 1;
            updateRawShape();
        } else {
            selectDataset();
        }
    } catch (cause) {
        if (request.value?.id === id) {
            error.value = String(cause);
        }
    } finally {
        if (request.value?.id === id) {
            working.value = "";
        }
    }
}

/**
 * Reinspect CSV after the user changes parsing and column-layout controls.
 *
 * @returns Reinspect CSV after the user changes parsing and column-layout
 * controls.
 */
function readCsv() {
    return inspect({
        delimiter: config.value.delimiter,
        headerRows: config.value.headerRows,
        dtype: config.value.dtype,
        csvLayout: config.value.csvLayout
    });
}

/** Map BSQ/BIL/BIP storage into the same generic dimension controls. */
function updateRawShape() {
    if (config.value.format !== "raw") {
        return;
    }

    let dimensions;

    if (rawLayout.value === "BSQ") {
        dimensions = [rawBands.value, rawRows.value, rawColumns.value];
    } else {
        if (rawLayout.value === "BIL") {
            dimensions = [rawRows.value, rawBands.value, rawColumns.value];
        } else {
            dimensions = [rawRows.value, rawColumns.value, rawBands.value];
        }
    }
    config.value.shape = dimensions;
    config.value.rowAxis = rawLayout.value === "BSQ" ? 1 : 0;
    config.value.columnAxis = rawLayout.value === "BIP" ? 1 : 2;
    config.value.indices = [0, 0, 0];
}

/** Validate one bounded source view before enabling Open Data. */
async function makePreview() {
    if (!request.value) {
        return;
    }
    if (!isDataImportConfiguration(config.value)) {
        error.value =
            "Check dimensions, indices, axes, and coordinate settings.";
        return;
    }
    const id = request.value.id;
    const value = JSON.parse(
        JSON.stringify(config.value)
    ) as DataImportConfiguration;
    working.value = "Reading preview…";
    error.value = "";
    try {
        const result = (await window.images!.inspectDataImport(
            id,
            value,
            true
        )) as DataImportPreview;
        if (request.value?.id !== id) {
            return;
        }
        preview.value = result;
        validated.value = JSON.stringify(value);
    } catch (cause) {
        if (request.value?.id === id) {
            error.value = String(cause);
        }
    } finally {
        if (request.value?.id === id) {
            working.value = "";
        }
    }
}

/** Complete the host question with the exact interpretation just previewed. */
async function accept() {
    if (!request.value || !preview.value) {
        return;
    }
    const id = request.value.id;
    working.value = "Opening data…";
    try {
        await window.images!.answerDataImport(
            id,
            JSON.parse(JSON.stringify(config.value))
        );
        if (request.value?.id === id) {
            request.value = null;
        }
    } catch (cause) {
        if (request.value?.id === id) {
            error.value = String(cause);
        }
    } finally {
        if (request.value?.id === id) {
            working.value = "";
        }
    }
}

/** Cancel both the question and any in-flight inspection/preview worker. */
async function cancel() {
    if (!request.value) {
        return;
    }
    const id = request.value.id;
    request.value = null;
    await window.images?.answerDataImport(id, null);
}

onMounted(() => {
    unsubscribe = window.images?.onDataImportRequest?.(value => {
        request.value = value;
        config.value = defaultImportConfiguration(value.filePath);
        datasetFilter.value = "";
        inspection.value = null;
        if (value.filePath.toLowerCase().endsWith(".csv")) {
            config.value.format = "csv";
            config.value.dtype = "float64";
            inspection.value = {
                format: "csv",
                datasets: [],
                defaults: {},
                notes: []
            };
        }
        rawLayout.value = "BSQ";
        preview.value = null;
        error.value = "";
        void inspect();
    });
});

onBeforeUnmount(() => {
    unsubscribe?.();
    void cancel();
});
</script>

<style scoped>
.data-import-dialog {
    width: 1100px;
    max-width: 96vw;
}
.source-name {
    overflow-wrap: anywhere;
    font-family: monospace;
    margin-bottom: 12px;
}
.import-columns {
    display: grid;
    grid-template-columns: minmax(300px, 1fr) minmax(280px, 1fr);
    gap: 24px;
}
.import-fields {
    display: grid;
    align-content: start;
    gap: 16px;
}
.import-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}
.import-note {
    opacity: 0.75;
    font-size: 12px;
}
.source-shape {
    font-family: monospace;
}
.import-preview {
    min-width: 0;
}
.import-preview img {
    width: 100%;
    height: 240px;
    object-fit: contain;
    image-rendering: pixelated;
    background: #111820;
}
.preview-values {
    overflow: auto;
}
table {
    font-family: monospace;
    border-collapse: collapse;
    font-size: 12px;
}
td {
    border: 1px solid #46515b;
    padding: 4px 8px;
    white-space: nowrap;
}
@media (max-width: 760px) {
    .import-columns {
        grid-template-columns: 1fr;
    }
}
</style>
