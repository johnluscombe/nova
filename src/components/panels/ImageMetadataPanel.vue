<template>
    <aside class="metadata-panel" aria-label="Image metadata">
        <div class="row items-center justify-between">
            <strong>Metadata</strong>
            <q-btn
                flat
                dense
                round
                icon="close"
                aria-label="Close metadata"
                @click="$emit('close')" />
        </div>
        <p v-if="widget.loading" role="status">Loading metadata…</p>
        <q-select
            v-if="widget.image.rasterBandCount"
            :model-value="widget.image.rasterBand"
            :options="
                widget.image.rasterBandNames?.map((label, i) => ({
                    label,
                    value: i + 1
                })) ??
                Array.from(
                    { length: widget.image.rasterBandCount },
                    (_, i) => i + 1
                )
            "
            :label="sourceSelectorLabel"
            emit-value
            map-options
            :disable="widget.loading"
            dense
            outlined
            @update:model-value="$emit('selectBand', $event)" />
        <dl>
            <template
                v-for="([label, value], index) in metadataEntries(widget)"
                :key="index">
                <dt>{{ label }}</dt>
                <dd>
                    <details v-if="label === 'CRS WKT'">
                        <summary>View full WKT definition</summary>
                        <pre>{{ value }}</pre>
                    </details>
                    <template v-else>
                        {{
                            typeof value === "number"
                                ? Number(value.toPrecision(7))
                                : (value ?? "Not available")
                        }}
                    </template>
                </dd>
            </template>
        </dl>
        <AttachedMetadata
            :attachments="widget.image.attachedMetadata ?? []"
            :candidates="metadataAxesCandidates(widget.image)"
            :axes-source="widget.image.axesSource ?? 'pixel'"
            :has-embedded-axes="!!widget.image.embeddedAxes"
            :notice="widget.image.axesNotice"
            :axes-preference="widget.metadataAxesSource"
            @select-axes="$emit('selectAxes', $event)" />
    </aside>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { ImageWindow } from "@/types/image-window";
import AttachedMetadata from "@/components/panels/AttachedMetadata.vue";
import { metadataAxesCandidates } from "@/utils/metadata-axes";

const props = defineProps<{ widget: ImageWindow }>();
defineEmits<{
    selectBand: [band: number];
    close: [];

    selectAxes: [source: string];
}>();
/** Describe the source selector using the active product's terminology. */
const sourceSelectorLabel = computed(() => {
    const format = String(props.widget.image.metadata?.Format ?? "");

    if (format.startsWith("Sentinel-1")) {
        return "Sentinel-1 measurement";
    }
    if (format.startsWith("NISAR")) {
        return "NISAR layer";
    }
    if (format.startsWith("UAVSAR")) {
        return "UAVSAR layer";
    }
    if (format.includes("PALSAR")) {
        return "PALSAR polarization";
    }
    if (format.startsWith("TerraSAR-X")) {
        return "TerraSAR-X measurement";
    }
    if (/^(RADARSAT|RCM)/.test(format)) {
        return "RADARSAT measurement";
    }
    if (format.startsWith("COSMO-SkyMed")) {
        return "COSMO-SkyMed measurement";
    }
    if (format === "ENVI") {
        return "ENVI band";
    }
    if (format === "CPHD") {
        return "CPHD channel";
    }

    return "GeoTIFF band";
});

/**
 * Build the metadata panel entries for the image and its plugin-provided
 * metadata.
 */
function metadataEntries(widget: ImageWindow) {
    return [
        ["Name", widget.image.name],
        ["Path", widget.image.path],
        ["Reader", widget.image.pluginName],
        ["Width", widget.image.width],
        ["Height", widget.image.height],
        ...Object.entries(widget.image.metadata ?? {})
    ];
}
</script>

<style scoped>
.metadata-panel {
    flex: 0 0 240px;
    max-width: 50%;
    overflow: auto;
    padding: 12px;
    background: var(--nova-panel);
    color: var(--nova-text);
    border-left: 1px solid var(--nova-border);
    font-size: 12px;
}

.metadata-panel dt {
    font-weight: 600;
    margin-top: 10px;
}

.metadata-panel dd {
    margin: 3px 0 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.metadata-panel summary {
    cursor: pointer;
    color: var(--nova-accent-text);
}

.metadata-panel pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 11px;
}
</style>
