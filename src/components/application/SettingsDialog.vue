<template>
    <q-dialog v-model="open">
        <q-card class="settings-dialog" role="dialog" aria-label="Settings">
            <q-card-section class="text-h6">Settings</q-card-section>
            <q-tabs
                v-model="activeTab"
                dense
                no-caps
                align="left"
                active-color="primary">
                <q-tab name="general" label="General" />
                <q-tab
                    v-if="hasScientificImagery"
                    name="scientific-imagery"
                    label="Scientific Imagery" />
            </q-tabs>
            <q-separator />
            <div class="settings-panels">
                <div
                    class="settings-panel"
                    :class="{
                        'settings-panel-inactive': activeTab !== 'general'
                    }"
                    :inert="activeTab !== 'general'"
                    :aria-hidden="activeTab !== 'general'"
                    role="tabpanel"
                    aria-label="General">
                    <q-card-section>
                        <div class="text-subtitle1 q-mb-sm">Appearance</div>
                        <div id="theme-label" class="text-body2 q-mb-xs">
                            Theme
                        </div>
                        <div
                            class="theme-options"
                            role="group"
                            aria-labelledby="theme-label">
                            <button
                                v-for="option in themeOptions"
                                :key="option.value"
                                type="button"
                                class="appearance-option"
                                :aria-pressed="theme === option.value"
                                @click="theme = option.value">
                                <q-icon
                                    :name="option.icon"
                                    size="24px"
                                    aria-hidden="true" />
                                <span>{{ option.label }}</span>
                            </button>
                        </div>
                        <p class="text-caption text-grey-7 q-mt-xs q-mb-md">
                            System follows your operating system’s appearance.
                        </p>
                        <div id="color-label" class="text-body2 q-mb-xs">
                            Color
                        </div>
                        <div
                            class="color-options"
                            role="group"
                            aria-labelledby="color-label">
                            <button
                                v-for="color in appColors"
                                :key="color.value"
                                type="button"
                                class="appearance-option"
                                :aria-pressed="appColor === color.value"
                                @click="appColor = color.value">
                                <span
                                    class="color-swatch"
                                    :style="{ background: color.primary }"
                                    aria-hidden="true">
                                    <q-icon
                                        v-if="appColor === color.value"
                                        name="check"
                                        size="18px" />
                                </span>
                                <span>{{ color.label }}</span>
                            </button>
                        </div>
                    </q-card-section>
                    <q-separator inset />
                    <q-card-section>
                        <div class="text-subtitle1 q-mb-sm">Widget windows</div>
                        <div class="row q-col-gutter-md">
                            <q-input
                                v-model.number="widgetSize.width"
                                class="col-6"
                                outlined
                                type="number"
                                min="260"
                                max="8192"
                                step="1"
                                label="Default width (px)" />
                            <q-input
                                v-model.number="widgetSize.height"
                                class="col-6"
                                outlined
                                type="number"
                                min="180"
                                max="8192"
                                step="1"
                                label="Default height (px)" />
                        </div>
                        <p class="text-caption q-mt-md q-mb-none">
                            Applies to newly opened widgets. Windows are fitted
                            to the available workspace; existing and restored
                            windows keep their saved sizes.
                        </p>
                    </q-card-section>
                    <q-separator inset />
                    <q-card-section>
                        <div class="text-subtitle1 q-mb-sm">
                            Image statistics
                        </div>
                        <q-select
                            v-model="percentiles"
                            outlined
                            multiple
                            use-chips
                            use-input
                            :input-debounce="0"
                            @filter="filterPercentiles"
                            :options="percentileOptions"
                            label="Percentiles"
                            aria-label="Percentiles"
                            hint="Select one or more percentiles"
                            @update:model-value="error = ''" />
                        <p class="text-caption q-mt-md">
                            Applies immediately to all open images. Large images
                            use sampled amplitude data.
                        </p>
                    </q-card-section>
                </div>
                <ScientificImagerySettings
                    v-if="open && hasScientificImagery"
                    class="settings-panel"
                    :class="{
                        'settings-panel-inactive':
                            activeTab !== 'scientific-imagery'
                    }"
                    :inert="activeTab !== 'scientific-imagery'"
                    :aria-hidden="activeTab !== 'scientific-imagery'"
                    ref="scientificSettings"
                    role="tabpanel"
                    aria-label="Scientific Imagery" />
            </div>
            <q-card-section v-if="error" class="text-negative" role="alert">
                {{ error }}
            </q-card-section>
            <q-card-actions align="right">
                <q-btn
                    flat
                    no-caps
                    label="Restore defaults"
                    @click="
                        percentiles = [...defaultPercentiles];
                        widgetSize = { ...defaultWidgetWindowSize };
                        scientificSettings?.reset();
                        theme = defaultTheme;
                        appColor = defaultAppColor;
                        error = '';
                    " />
                <q-btn flat no-caps label="Cancel" @click="open = false" />
                <q-btn
                    color="primary"
                    no-caps
                    label="Save"
                    :disable="
                        activeTab === 'scientific-imagery' &&
                        !scientificSettings
                    "
                    @click="save" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import {
    computed,
    defineAsyncComponent,
    onBeforeUnmount,
    ref,
    watch
} from "vue";
import type { ImagePluginStatus } from "@/types/image";
import {
    appColors,
    defaultAppColor,
    selectedAppColor,
    previewAppColor,
    saveAppColor,
    validateAppColor
} from "@/composables/useAppColor";
import {
    defaultTheme,
    selectedTheme,
    previewTheme,
    saveTheme,
    validateTheme
} from "@/composables/useTheme";
import {
    validatePercentiles,
    defaultPercentiles,
    selectedPercentiles,
    savePercentiles,
    defaultWidgetWindowSize,
    widgetWindowSize,
    validateWidgetWindowSize,
    saveWidgetWindowSize
} from "@/composables/useSettings";

const props = defineProps<{ pluginStatus?: ImagePluginStatus | null }>();
const hasScientificImagery = computed(
    () =>
        props.pluginStatus?.plugins.some(plugin => plugin.id === "nova.sicd") ??
        false
);
const ScientificImagerySettings = defineAsyncComponent(
    () =>
        import("../../../src-electron/electron-assets/plugins/scientific-imagery/components/SettingsPanel.vue")
);
const scientificSettings =
    ref<InstanceType<typeof ScientificImagerySettings>>();
const activeTab = ref("general");

watch(hasScientificImagery, available => {
    if (!available) {
        activeTab.value = "general";
    }
});

const error = ref("");
const open = defineModel<boolean>({ default: false });
const percentiles = ref<number[]>([]);
const widgetSize = ref({ ...widgetWindowSize.value });
const theme = ref(selectedTheme.value);
const appColor = ref(selectedAppColor.value);
const themeOptions = [
    { label: "System", value: "system", icon: "brightness_auto" },
    { label: "Light", value: "light", icon: "light_mode" },
    { label: "Dark", value: "dark", icon: "dark_mode" }
] as const;

const allPercentiles = Array.from({ length: 101 }, (_, index) => index);
const percentileOptions = ref(allPercentiles);

/**
 * Filter percentile choices using the typed query without changing the
 * current selection.
 */
function filterPercentiles(
    query: string,
    update: (callback: () => void) => void
) {
    update(() => {
        percentileOptions.value = allPercentiles.filter(value =>
            String(value).includes(query.trim())
        );
    });
}

watch(
    open,
    value => {
        if (value) {
            percentiles.value = [...selectedPercentiles.value];
            widgetSize.value = { ...widgetWindowSize.value };
            activeTab.value = "general";
            theme.value = selectedTheme.value;
            appColor.value = selectedAppColor.value;
            error.value = "";
        }
    },
    { immediate: true }
);

watch(
    [theme, appColor, open],
    ([draftTheme, draftColor, isOpen]) => {
        previewTheme.value = isOpen ? draftTheme : null;
        previewAppColor.value = isOpen ? draftColor : null;
    },
    { immediate: true }
);

onBeforeUnmount(() => {
    previewTheme.value = null;
    previewAppColor.value = null;
});

/**
 * Validate all setting groups, persist their preferences, and close the
 * dialog on success.
 */
function save() {
    try {
        validatePercentiles(percentiles.value);
        validateWidgetWindowSize(widgetSize.value);
        try {
            scientificSettings.value?.validate();
        } catch (cause) {
            activeTab.value = "scientific-imagery";
            throw cause;
        }
        validateTheme(theme.value);
        validateAppColor(appColor.value);
        scientificSettings.value?.save();
        savePercentiles(percentiles.value);
        saveWidgetWindowSize(widgetSize.value);
        saveTheme(theme.value);
        saveAppColor(appColor.value);
        open.value = false;
    } catch (cause) {
        error.value =
            cause instanceof Error ? cause.message : "Unable to save settings.";
    }
}
</script>

<style scoped>
.settings-dialog.q-card {
    display: flex;
    flex-direction: column;
    width: 640px;
    max-width: 90vw;
    max-height: min(90dvh, calc(100dvh - var(--nova-titlebar-height) - 48px));
    overflow: hidden;
}

.settings-dialog > :not(.settings-panels) {
    flex-shrink: 0;
}

.settings-panels {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
    overflow: hidden;
}

.settings-panel {
    /* Both tabs contribute to the same grid row, reserving the taller height. */
    grid-area: 1 / 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
}

.settings-panel-inactive {
    visibility: hidden;
    pointer-events: none;
}

.theme-options,
.color-options {
    display: grid;
    gap: 8px;
}

.theme-options {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.color-options {
    grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
}

.appearance-option {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 76px;
    padding: 10px 4px;
    border: 2px solid var(--nova-border);
    border-radius: 8px;
    background: var(--nova-surface);
    color: var(--nova-text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
}

.appearance-option:hover {
    background: var(--nova-hover);
}

.appearance-option[aria-pressed="true"] {
    border-color: var(--nova-accent-text);
    background: var(--nova-selected);
}

.appearance-option:focus-visible {
    outline: 2px solid var(--nova-accent-text);
    outline-offset: 2px;
}

.color-swatch {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: white;
}
</style>
