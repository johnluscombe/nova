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
                <p>
                    Options apply to this run only. Saved defaults will not
                    change.
                </p>
                <div class="row q-col-gutter-lg">
                    <div class="col-12 col-md-6">
                        <PluginSettingsPanel
                            plugin-id=""
                            :tab="configuration.tab"
                            v-model="values"
                            :disabled="loading" />
                    </div>
                    <div class="col-12 col-md-6">
                        <div v-if="loading" role="status" class="q-mb-md">
                            <q-spinner class="q-mr-sm" />
                            {{
                                rendering
                                    ? "Calculating preview…"
                                    : "Checking options…"
                            }}
                        </div>
                        <p
                            v-if="error || validationError"
                            role="alert"
                            class="text-negative"
                            style="white-space: pre-wrap">
                            {{ error || validationError }}
                        </p>
                        <p
                            v-if="preview"
                            role="status"
                            style="white-space: pre-wrap">
                            {{ preview.summary }}
                        </p>
                        <img
                            v-if="preview?.imageDataUrl"
                            :src="preview.imageDataUrl"
                            alt="Calculated processing preview"
                            style="
                                max-width: 100%;
                                max-height: 360px;
                                object-fit: contain;
                            " />
                        <q-btn
                            outline
                            label="Calculate Preview"
                            :disable="loading || !valid"
                            @click="calculate(true)" />
                    </div>
                </div>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn flat label="Cancel" @click="emit('answer', null)" />
                <q-btn
                    color="primary"
                    :label="configuration.submitLabel"
                    :disable="loading || !valid || !checked"
                    @click="emit('answer', { ...values })" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from "vue";
import type {
    PluginActionDialog,
    PluginActionValues,
    PluginActionPreview
} from "@nova/plugin-sdk";
import PluginSettingsPanel from "./PluginSettingsPanel.vue";
import { validateSettingValue } from "@/types/plugin-settings";

const props = defineProps<{ configuration: PluginActionDialog }>();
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
        return cause instanceof Error
            ? cause.message
            : "Enter valid run options.";
    }
});

const valid = computed(() => !validationError.value);

/** Ignore old responses after field edits or dialog dismissal. */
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
            checked.value = true;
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

watch(
    values,
    () => {
        ++revision;
        checked.value = false;
        preview.value = null;
        clearTimeout(timer);
        if (valid.value) {
            timer = setTimeout(() => calculate(false), 350);
        }
    },
    { deep: true, immediate: true }
);
onBeforeUnmount(() => {
    clearTimeout(timer);
    ++revision;
});
</script>
