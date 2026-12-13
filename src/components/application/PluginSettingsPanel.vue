<template>
    <div>
        <q-card-section v-for="group in tab.groups" :key="group.id">
            <div class="text-subtitle1 q-mb-sm">{{ group.label }}</div>
            <p v-if="group.description" class="text-caption">
                {{ group.description }}
            </p>
            <div v-for="field in group.fields" :key="field.key" class="q-mb-md">
                <q-toggle
                    v-if="field.type === 'boolean'"
                    :model-value="modelValue[field.key]"
                    :label="field.label"
                    :disable="disabled"
                    @update:model-value="update(field.key, $event)" />
                <q-select
                    v-else-if="field.type === 'select'"
                    :model-value="modelValue[field.key]"
                    :options="field.options"
                    :label="field.label"
                    :disable="disabled"
                    outlined
                    emit-value
                    map-options
                    @update:model-value="update(field.key, $event)" />
                <q-input
                    v-else
                    :model-value="inputValue(field.key)"
                    :label="field.label"
                    :type="field.type === 'number' ? 'number' : 'text'"
                    :min="field.min"
                    :max="field.max"
                    :step="field.step ?? (field.integer ? 1 : 'any')"
                    :disable="disabled"
                    outlined
                    @update:model-value="
                        update(
                            field.key,
                            field.type === 'number'
                                ? numberValue($event)
                                : String($event ?? '')
                        )
                    ">
                    <template
                        v-if="
                            field.type === 'file' || field.type === 'directory'
                        "
                        #append>
                        <q-btn
                            flat
                            round
                            icon="folder_open"
                            :aria-label="`Browse ${field.label}`"
                            :disable="disabled || browsing"
                            @click="browse(field.key)" />
                    </template>
                </q-input>
                <div v-if="field.description" class="text-caption q-mt-xs">
                    {{ field.description }}
                </div>
            </div>
        </q-card-section>
    </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import type { PluginSettingsTab, PluginSettingValue } from "@nova/plugin-sdk";

const props = defineProps<{
    pluginId: string;
    tab: PluginSettingsTab;
    modelValue: Record<string, PluginSettingValue>;
    disabled?: boolean;
}>();

const emit = defineEmits<{
    "update:modelValue": [values: Record<string, PluginSettingValue>];
    error: [message: string];
}>();

const browsing = ref(false);

/**
 * Supply only the scalar types accepted by a text/number input.
 *
 * @param key - Property, dataset, or settings key to resolve.
 * @returns Supply only the scalar types accepted by a text/number input.
 */
function inputValue(key: string): string | number {
    const value = props.modelValue[key];
    return typeof value === "number" ? value : String(value ?? "");
}

/**
 * Preserve empty numeric input as invalid rather than silently coercing it to
 * zero.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Preserve empty numeric input as invalid rather than silently
 * coercing it to zero.
 */
function numberValue(value: unknown): number | string {
    return value === "" || value === null ? "" : Number(value);
}

/**
 * Replace a draft field without mutating the incoming preference object.
 *
 * @param key - Property, dataset, or settings key to resolve.
 * @param value - Untrusted or current value to validate or transform.
 */
function update(key: string, value: PluginSettingValue) {
    emit("update:modelValue", { ...props.modelValue, [key]: value });
}

/**
 * Ask the host to browse only this plugin's declared file/folder field.
 *
 * @param key - Property, dataset, or settings key to resolve.
 */
async function browse(key: string) {
    browsing.value = true;
    try {
        const value = await window.images!.browsePluginSetting(
            props.pluginId,
            key
        );
        if (value !== null) {
            update(key, value);
        }
    } catch (cause) {
        emit(
            "error",
            cause instanceof Error ? cause.message : "Unable to choose a path."
        );
    } finally {
        browsing.value = false;
    }
}
</script>
