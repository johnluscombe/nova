<template>
    <section class="raw-metadata">
        <button
            type="button"
            aria-haspopup="dialog"
            :aria-expanded="expanded"
            @click="toggle">
            Raw source metadata
        </button>
        <q-dialog v-model="expanded">
            <q-card
                class="nova-dialog-card raw-metadata-dialog"
                role="dialog"
                aria-label="Raw source metadata">
                <q-card-section
                    class="row items-center justify-between no-wrap">
                    <div>
                        <div class="text-h6">Raw source metadata</div>
                        <div class="text-caption">{{ image.name }}</div>
                    </div>
                    <q-btn
                        flat
                        dense
                        round
                        icon="close"
                        aria-label="Close raw metadata"
                        @click="expanded = false" />
                </q-card-section>
                <q-card-section class="nova-dialog-body">
                    <p v-if="loading" role="status">Loading raw metadata…</p>
                    <p v-else-if="error" role="alert">{{ error }}</p>
                    <template v-else-if="content !== undefined">
                        <section
                            v-for="(document, index) in documents"
                            :key="index">
                            <div
                                class="row items-center justify-between no-wrap">
                                <h2 class="text-subtitle2">
                                    {{ document.title }}
                                </h2>
                                <q-btn
                                    v-if="index === 0"
                                    flat
                                    dense
                                    round
                                    icon="content_copy"
                                    aria-label="Copy all metadata"
                                    title="Copy all metadata"
                                    :disable="copying"
                                    @click="copyAll" />
                            </div>
                            <pre
                                tabindex="0"
                                aria-label="Raw metadata document"
                                >{{ document.content }}</pre>
                        </section>
                    </template>
                </q-card-section>
                <q-card-actions align="right">
                    <span v-if="copyStatus" role="status" class="text-caption">
                        {{ copyStatus }}
                    </span>
                    <q-btn
                        flat
                        no-caps
                        label="Close"
                        @click="expanded = false" />
                </q-card-actions>
            </q-card>
        </q-dialog>
    </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { ImageInfo } from "@/types/image";
import { metadataDocuments } from "@/utils/raw-metadata";

const props = defineProps<{ image: ImageInfo }>();

const expanded = ref(false);
const loading = ref(false);
const content = ref<string>();
const format = ref("");
const error = ref("");
const copying = ref(false);
const copyStatus = ref("");
let generation = 0;

const documents = computed(() =>
    metadataDocuments(format.value, content.value ?? "")
);

/** Reset metadata when the source or selected product layer changes. */
watch(
    [
        () => props.image.path,
        () => props.image.pluginId,
        () => props.image.rasterBand
    ],
    () => {
        generation++;
        copyStatus.value = "";
        content.value = undefined;
        error.value = "";
        loading.value = false;
        if (expanded.value) {
            void load();
        }
    }
);

/** Open a large metadata dialog and fetch source metadata on demand. */
async function toggle() {
    copyStatus.value = "";
    expanded.value = !expanded.value;
    if (expanded.value) {
        await load();
    }
}

/** Copy all formatted documents, including XML extracted from JSON metadata. */
async function copyAll() {
    if (loading.value || content.value === undefined || copying.value) {
        return;
    }
    const current = generation;
    copying.value = true;
    copyStatus.value = "";
    try {
        await navigator.clipboard.writeText(
            documents.value
                .map(document => `${document.title}\n\n${document.content}`)
                .join("\n\n")
        );
        if (current === generation) {
            copyStatus.value = "Copied to clipboard.";
        }
    } catch {
        if (current === generation) {
            copyStatus.value = "Could not copy metadata. Please try again.";
        }
    } finally {
        copying.value = false;
    }
}

/** Read the current selection, ignoring any previous selection's pending result. */
async function load() {
    if (loading.value || content.value !== undefined) {
        return;
    }
    const current = ++generation;
    loading.value = true;
    error.value = "";
    try {
        if (!window.images) {
            throw new Error(
                "Raw metadata is available in the desktop application."
            );
        }
        const result = await window.images.rawMetadata(
            props.image.path,
            props.image.pluginId,
            props.image.rasterBand
        );
        if (current !== generation) {
            return;
        }
        format.value = result.format;
        content.value = result.content;
    } catch (cause) {
        if (current === generation) {
            error.value =
                cause instanceof Error ? cause.message : String(cause);
        }
    } finally {
        if (current === generation) {
            loading.value = false;
        }
    }
}
</script>

<style scoped>
.raw-metadata {
    margin-top: 16px;
}
button {
    border: 0;
    padding: 0;
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
    color: var(--nova-accent-text);
}
.raw-metadata-dialog {
    width: 1100px;
    max-width: 94vw;
    height: 85vh;
}

pre {
    margin: 0;
    line-height: 1.6;
    white-space: pre;
    font-family: monospace;
    padding: 8px;
    background: var(--nova-panel);
    border: 1px solid var(--nova-border);
}
</style>
