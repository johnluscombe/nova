<template>
    <q-dialog :model-value="true" persistent>
        <q-card
            class="nova-dialog-card"
            role="dialog"
            :aria-label="configuration.title"
            style="width: 960px; max-width: 95vw">
            <q-card-section class="text-h6">
                {{ configuration.title }}
            </q-card-section>
            <q-card-section class="nova-dialog-body">
                <PluginUIFrame
                    :key="configuration.uiUrl"
                    v-if="configuration.uiUrl"
                    :configuration="configuration"
                    @draft="values = $event"
                    @checked="checked = $event"
                    @busy="loading = $event"
                    @error="error = $event"
                    @submit="submit"
                    @cancel="emit('answer', null)" />
                <template v-else>
                    <p>
                        Options apply to this run only. Saved defaults will not
                        change.
                    </p>
                    <div class="run-options-layout">
                        <div class="run-options-column">
                            <PluginSettingsPanel
                                plugin-id=""
                                :tab="configuration.tab"
                                v-model="values"
                                :disabled="loading" />
                        </div>
                        <div class="run-options-column">
                            <section
                                class="run-preview"
                                aria-label="Processing preview">
                                <h2 class="run-preview__heading">Preview</h2>
                                <div
                                    class="run-preview__stage"
                                    :aria-busy="loading">
                                    <img
                                        v-if="preview?.imageDataUrl"
                                        :src="preview.imageDataUrl"
                                        alt="Calculated processing preview" />
                                    <div
                                        v-else
                                        class="run-preview__placeholder">
                                        <q-icon
                                            name="image"
                                            size="36px"
                                            aria-hidden="true" />
                                        <p>
                                            Calculate a preview to inspect these
                                            options.
                                        </p>
                                    </div>
                                </div>
                                <q-btn
                                    class="full-width"
                                    outline
                                    icon="image_search"
                                    label="Calculate Preview"
                                    :disable="loading || !valid"
                                    @click="calculate(true)" />
                                <div class="run-preview__status" role="status">
                                    <template v-if="loading">
                                        <q-spinner class="q-mr-sm" />
                                        {{
                                            rendering
                                                ? "Calculating preview…"
                                                : "Checking options…"
                                        }}
                                    </template>
                                </div>
                                <p
                                    v-if="error || validationError"
                                    role="alert"
                                    class="run-preview__error text-negative">
                                    {{ error || validationError }}
                                </p>
                                <div
                                    v-if="preview"
                                    class="run-preview__summary"
                                    role="status">
                                    <h2 class="run-preview__heading">
                                        Run summary
                                    </h2>
                                    <dl v-if="summaryFields.length">
                                        <template
                                            v-for="field in summaryFields"
                                            :key="field.label">
                                            <dt>{{ field.label }}</dt>
                                            <dd>{{ field.value }}</dd>
                                        </template>
                                    </dl>
                                    <p
                                        v-for="note in summaryNotes"
                                        :key="note"
                                        class="run-preview__note">
                                        {{ note }}
                                    </p>
                                </div>
                            </section>
                        </div>
                    </div>
                </template>
                <p
                    v-if="configuration.uiUrl && error"
                    role="alert"
                    class="text-negative">
                    {{ error }}
                </p>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn flat label="Cancel" @click="emit('answer', null)" />
                <q-btn
                    color="primary"
                    :label="configuration.submitLabel"
                    :disable="loading || !valid || !checked"
                    @click="submit" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from "vue";
import type { PluginActionValues, PluginActionPreview } from "@nova/plugin-sdk";
import PluginSettingsPanel from "./PluginSettingsPanel.vue";
import PluginUIFrame from "./PluginUIFrame.vue";
import { validateSettingValue } from "@/types/plugin-settings";
import type { HostedActionDialog } from "@/types/plugin-ui";

/** Coalesce edits before requesting a readiness preview from the plugin. */
const PREVIEW_DEBOUNCE_MS = 350;

const props = defineProps<{ configuration: HostedActionDialog }>();

const emit = defineEmits<{ answer: [values: PluginActionValues | null] }>();

const fields = props.configuration.tab.groups.flatMap(group => group.fields);

const values = ref<PluginActionValues>(
    Object.fromEntries(fields.map(field => [field.key, field.default]))
);

const preview = ref<PluginActionPreview | null>(null);
const loading = ref(false);
const rendering = ref(false);
const checked = ref(false);
const error = ref("");
let revision = 0;
let timer: ReturnType<typeof setTimeout>;

const validationError = computed(() => {
    try {
        fields.forEach(field =>
            validateSettingValue(field, values.value[field.key])
        );
        return "";
    } catch (cause) {
        if (cause instanceof Error) {
            return cause.message;
        }
        return "Enter valid run options.";
    }
});

const valid = computed(() => !validationError.value);

/** Present generic newline/label summaries without format-specific renderer logic. */
const summaryLines = computed(
    () => preview.value?.summary.split("\n").filter(line => line.trim()) ?? []
);

const summaryFields = computed(() =>
    summaryLines.value.flatMap(line => {
        const separator = line.indexOf(":");
        if (separator > 0 && separator < 60) {
            return [
                {
                    label: line.slice(0, separator),
                    value: line.slice(separator + 1).trim()
                }
            ];
        }
        return [];
    })
);

const summaryNotes = computed(() =>
    summaryLines.value.filter(line => {
        const separator = line.indexOf(":");
        return separator <= 0 || separator >= 60;
    })
);

watch(
    values,
    () => {
        ++revision;
        checked.value = false;
        preview.value = null;
        clearTimeout(timer);
        if (!props.configuration.uiUrl && valid.value) {
            timer = setTimeout(() => calculate(false), PREVIEW_DEBOUNCE_MS);
        }
    },
    { deep: true, immediate: true }
);

/** Confirm only a validated, checked draft with no preview still running. */
function submit() {
    if (!loading.value && valid.value && checked.value) {
        emit("answer", { ...values.value });
    }
}

/**
 * Ignore old responses after field edits or dialog dismissal.
 *
 * @param render - Whether to calculate image preview pixels as well as
 * metadata.
 */
async function calculate(render: boolean) {
    clearTimeout(timer);
    const current = ++revision;
    loading.value = true;
    rendering.value = render;
    error.value = "";
    try {
        const result = await window.images!.previewActionConfiguration(
            { ...values.value },
            render
        );
        if (current === revision) {
            preview.value = result;
            checked.value = result.ready !== false;
        }
    } catch (cause) {
        if (current === revision) {
            error.value =
                cause instanceof Error ? cause.message : String(cause);
            checked.value = false;
        }
    } finally {
        if (current === revision) {
            loading.value = false;
        }
    }
}

onBeforeUnmount(() => {
    clearTimeout(timer);
    ++revision;
});
</script>

<style scoped>
.run-options-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 24px;
    align-items: start;
}

.run-options-column {
    min-width: 0;
}

@media (max-width: 650px) {
    .run-options-layout {
        grid-template-columns: minmax(0, 1fr);
    }
}

.run-preview {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border: 1px solid #dce1e6;
    border-radius: 8px;
}

.run-preview__heading {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.5;
}

.run-preview__stage {
    display: grid;
    place-items: center;
    height: 280px;
    overflow: hidden;
    border-radius: 4px;
    background: #f1f3f5;
}

.run-preview__stage img {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
}

.run-preview__placeholder {
    padding: 24px;
    color: #627080;
    text-align: center;
}

.run-preview__placeholder p {
    margin: 12px 0 0;
}

.run-preview__status {
    min-height: 20px;
    color: #627080;
    font-size: 12px;
}

.run-preview__summary dl {
    display: grid;
    grid-template-columns: minmax(90px, auto) minmax(0, 1fr);
    gap: 8px 16px;
    margin: 12px 0;
    font-size: 13px;
    line-height: 1.5;
}

.run-preview__summary dt {
    color: #627080;
}

.run-preview__summary dd {
    margin: 0;
    overflow-wrap: anywhere;
}

.run-preview__note {
    margin: 12px 0 0;
    color: #627080;
    font-size: 12px;
    line-height: 1.6;
}

.run-preview__error {
    margin: 0;
    white-space: pre-wrap;
}
</style>
