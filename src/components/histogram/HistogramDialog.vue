<template>
    <q-dialog
        :model-value="true"
        @update:model-value="!$event && $emit('close')">
        <q-card
            class="nova-dialog-card histogram-dialog"
            role="region"
            aria-label="Image histograms">
            <q-card-section class="row items-center">
                <strong>Histograms</strong>
                <q-space />
                <q-btn
                    flat
                    dense
                    round
                    icon="close"
                    aria-label="Close histograms"
                    @click="$emit('close')" />
            </q-card-section>
            <ClassificationBanner :marking="classification" scope="Product" />
            <div class="nova-dialog-body">
                <div class="histogram-controls">
                    <q-select
                        v-model="bins"
                        :options="[16, 32, 64, 128, 256]"
                        label="Histogram bins"
                        outlined
                        dense />
                    <q-btn-toggle
                        v-model="percent"
                        :options="[
                            { label: 'Count', value: false },
                            { label: 'Percent', value: true }
                        ]"
                        no-caps
                        unelevated
                        toggle-color="primary"
                        aria-label="Histogram vertical scale" />
                    <q-checkbox
                        v-model="useRegions"
                        label="Use selected polygons"
                        :disable="!images.some(image => image.region)" />
                    <q-btn
                        flat
                        no-caps
                        icon="refresh"
                        label="Refresh"
                        :disable="entries.some(entry => entry.loading)"
                        @click="load" />
                </div>
                <div class="histogram-grid">
                    <section
                        v-for="entry in entries"
                        :key="entry.id"
                        class="histogram-product"
                        :aria-label="`Histogram for ${entry.name}`">
                        <h3>{{ entry.name }}</h3>
                        <p class="histogram-scope">{{ entry.scope }}</p>
                        <p v-if="entry.loading" role="status">
                            Loading histogram…
                        </p>
                        <p v-else-if="entry.error" role="alert">
                            {{ entry.error }}
                        </p>
                        <HistogramChart
                            v-else-if="entry.data"
                            :data="rebinHistogram(entry.data, bins)"
                            :name="entry.name"
                            :percent="percent" />
                    </section>
                </div>
                <p class="histogram-note">
                    Each histogram uses its own quantity and range. Nonfinite
                    and transparent values are excluded; large images may be
                    sampled. Preview values describe displayed luminance, not
                    original scientific samples.
                </p>
            </div>
            <ClassificationBanner :marking="classification" scope="Product" />
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from "vue";
import HistogramChart from "./HistogramChart.vue";
import ClassificationBanner from "@/components/classification/ClassificationBanner.vue";
import { DEFAULT_CLASSIFICATION_POLICY } from "@/types/classification";
import type { HistogramData } from "@/types/histogram";
import type { ImageWindow } from "@/types/image-window";
import { combinedProductClassification } from "@/utils/classification";
import { readHistogram, rebinHistogram } from "@/utils/histogram";

/** Compare active and linked-image distributions using current source scaling, bands, and optional saved regions. */
const props = defineProps<{ images: ImageWindow[] }>();

defineEmits<{ close: [] }>();

const bins = ref(64);
const percent = ref(false);
const useRegions = ref(props.images.some(image => image.region));

const entries = ref<
    {
        id: number;
        name: string;
        scope: string;
        loading: boolean;
        error?: string;
        data?: HistogramData;
    }[]
>([]);

let version = 0;

const classification = computed(() =>
    combinedProductClassification(
        props.images.map(widget => widget.image),
        window.classificationPolicy ?? DEFAULT_CLASSIFICATION_POLICY
    )
);

watch(
    [
        () => props.images.map(widget => [widget.image, widget.region]),
        useRegions
    ],
    load,
    { immediate: true }
);

/** Load each source independently; closing or restarting a request discards obsolete responses. */
async function load() {
    const request = ++version;
    const sources = props.images.map(widget => {
        return {
            id: widget.id,
            image: widget.image,
            region: useRegions.value
                ? widget.region?.map(point => ({ ...point }))
                : undefined,
            name:
                useRegions.value && widget.region
                    ? (widget.polygons?.find(
                          polygon => polygon.id === widget.activePolygonId
                      )?.name ?? "Selected polygon")
                    : "Whole image"
        };
    });
    entries.value = sources.map(source => ({
        id: source.id,
        name: source.image.name,
        scope: source.name,
        loading: true
    }));
    await Promise.all(
        sources.map(async source => {
            try {
                const data = await readHistogram(source.image, source.region);
                if (request !== version) {
                    return;
                }
                const entry = entries.value.find(
                    entry => entry.id === source.id
                );
                if (entry) {
                    entry.data = data;
                    entry.loading = false;
                }
            } catch (cause) {
                if (request !== version) {
                    return;
                }
                const entry = entries.value.find(
                    entry => entry.id === source.id
                );
                if (entry) {
                    entry.error =
                        cause instanceof Error ? cause.message : String(cause);
                    entry.loading = false;
                }
            }
        })
    );
}

onBeforeUnmount(() => {
    version++;
});
</script>

<style scoped>
.histogram-dialog {
    width: 1100px;
    max-width: 96vw;
    max-height: 90vh;
    display: flex;
    flex-direction: column;
    color: var(--nova-text);
    background: var(--nova-surface);
}

.histogram-controls {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding: 8px 16px;
}

.histogram-controls :deep(.q-select) {
    min-width: 120px;
}

.histogram-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
    gap: 16px;
    padding: 16px;
}

.histogram-product {
    min-width: 0;
    border: 1px solid var(--nova-border);
    border-radius: 4px;
}

h3 {
    font-size: 14px;
    margin: 12px 12px 4px;
    overflow-wrap: anywhere;
}

.histogram-scope,
.histogram-note {
    font-size: 12px;
    padding-inline: 12px;
}
</style>
