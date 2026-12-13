<template>
    <section class="ribbon" aria-label="Workspace ribbon">
        <q-tabs
            v-model="activeTab"
            dense
            no-caps
            align="left"
            class="ribbon-tabs"
            active-color="primary"
            indicator-color="primary">
            <q-tab name="home" label="Home" />
            <q-tab
                v-if="imageContext.available"
                name="image-tools"
                :label="imageContext.video ? 'Video' : 'Image'" />
            <q-tab
                v-if="hasAnalysisTools"
                name="analysis-tools"
                label="Analysis" />
            <q-tab
                v-for="tab in pluginTabs"
                :key="tab.key"
                :name="tab.key"
                :label="tab.label" />
        </q-tabs>
        <div class="ribbon-content">
            <template v-if="activeTab === 'home'">
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="workspace-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="note_add"
                            label="New"
                            title="New workspace"
                            :disable="busy"
                            @click="$emit('newWorkspace')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="folder_open"
                            label="Open"
                            title="Open workspace"
                            :disable="busy"
                            @click="$emit('openWorkspace')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="save"
                            label="Save"
                            title="Save workspace (Ctrl/Cmd+S)"
                            :disable="busy || !hasWorkspace"
                            @click="$emit('saveWorkspace')" />
                        <q-btn
                            v-for="button in homeButtons('file')"
                            :key="button.key"
                            flat
                            stack
                            no-caps
                            :icon="button.icon ?? 'extension'"
                            :label="button.label"
                            :disable="pluginButtonDisabled(button)"
                            @click="
                                $emit(
                                    'pluginAction',
                                    button.pluginId,
                                    button.id
                                )
                            " />
                    </div>
                    <div id="workspace-group-label" class="ribbon-group-label">
                        Workspace
                    </div>
                </div>
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="image-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="add_photo_alternate"
                            label="Add Image"
                            aria-label="Add Image"
                            :disable="
                                busy || !hasWorkspace || !hasImageDecoders
                            "
                            @click="$emit('openImage')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="ios_share"
                            label="Export"
                            title="Export image"
                            :disable="busy || !imageContext.canSave"
                            @click="$emit('saveImage')" />
                        <q-btn
                            v-for="button in homeButtons('image')"
                            :key="button.key"
                            flat
                            stack
                            no-caps
                            :icon="button.icon ?? 'extension'"
                            :label="button.label"
                            :disable="pluginButtonDisabled(button)"
                            @click="
                                $emit(
                                    'pluginAction',
                                    button.pluginId,
                                    button.id
                                )
                            " />
                    </div>
                    <div id="image-group-label" class="ribbon-group-label">
                        Image
                    </div>
                </div>
                <WindowRibbonGroup
                    :state="imageContext.windowLayout"
                    :can-compare="!!imageContext.canCompare"
                    @compare="$emit('compare')"
                    :busy="busy"
                    @arrange="$emit('arrangeWindows', $event)" />
            </template>
            <template
                v-if="activeTab === 'image-tools' && imageContext.available">
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="view-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="info"
                            label="Metadata"
                            :disable="!hasActiveWidget"
                            @click="$emit('metadata')" />

                        <q-btn
                            flat
                            stack
                            no-caps
                            v-if="!imageContext.standard && !imageContext.video"
                            icon="square_foot"
                            label="Axes"
                            :disable="
                                !(
                                    hasSliceImage ||
                                    (imageContext.video && imageContext.canZoom)
                                )
                            "
                            :aria-pressed="axesActive"
                            :color="axesActive ? 'primary' : undefined"
                            @click="$emit('axes')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            :icon="
                                imageContext.standard || imageContext.video
                                    ? 'colorize'
                                    : 'my_location'
                            "
                            :label="
                                imageContext.standard || imageContext.video
                                    ? 'Eyedropper'
                                    : 'Pixel Values'
                            "
                            :disable="
                                !(
                                    hasSliceImage ||
                                    (imageContext.video && imageContext.canZoom)
                                )
                            "
                            :aria-pressed="pixelValuesActive"
                            :color="pixelValuesActive ? 'primary' : undefined"
                            @click="$emit('pixelValues')" />
                    </div>
                    <div id="view-group-label" class="ribbon-group-label">
                        View
                    </div>
                </div>
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="zoom-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="zoom_in"
                            label="Zoom In"
                            :disable="
                                !imageContext.canZoom ||
                                (imageContext.zoom ?? 1) >= MAX_IMAGE_ZOOM
                            "
                            @click="$emit('zoom', 'in')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="zoom_out"
                            label="Zoom Out"
                            :disable="
                                !imageContext.canZoom ||
                                (imageContext.zoom ?? 1) <= 1
                            "
                            @click="$emit('zoom', 'out')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="fit_screen"
                            label="Fit"
                            :disable="!imageContext.canZoom"
                            @click="$emit('zoom', 'fit')" />
                    </div>
                    <div id="zoom-group-label" class="ribbon-group-label">
                        Zoom
                    </div>
                </div>
                <div
                    v-if="!imageContext.standard && !imageContext.video"
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="edit-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            v-if="!imageContext.standard && !imageContext.video"
                            icon="tune"
                            label="Scaling"
                            :disable="
                                !scalingState.options.length ||
                                scalingState.loading ||
                                busy
                            ">
                            <q-menu>
                                <q-list dense aria-label="Image scaling">
                                    <q-item
                                        v-for="option in scalingOptions"
                                        :key="option.value"
                                        clickable
                                        role="menuitemradio"
                                        :aria-checked="
                                            scalingState.value === option.value
                                        "
                                        v-close-popup
                                        :disable="
                                            !scalingState.options.includes(
                                                option.value
                                            )
                                        "
                                        :active="
                                            scalingState.value === option.value
                                        "
                                        @click="$emit('scaling', option.value)">
                                        <q-item-section>
                                            {{ option.label }}
                                        </q-item-section>
                                        <q-item-section
                                            side
                                            v-if="
                                                scalingState.value ===
                                                option.value
                                            ">
                                            <q-icon name="check" />
                                        </q-item-section>
                                    </q-item>
                                </q-list>
                            </q-menu>
                        </q-btn>
                        <q-btn
                            flat
                            stack
                            no-caps
                            v-if="!imageContext.standard && !imageContext.video"
                            icon="palette"
                            label="Color Scale"
                            :disable="busy || !hasSliceImage"
                            @click="$emit('colorScale')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="crop"
                            v-if="!imageContext.video"
                            label="Crop"
                            :disable="busy || !cropState.available"
                            :aria-pressed="cropState.active"
                            :color="cropState.active ? 'primary' : undefined"
                            @click="$emit('crop')" />
                    </div>
                    <div id="edit-group-label" class="ribbon-group-label">
                        Edit
                    </div>
                </div>
                <template v-if="imageContext.standard || imageContext.video">
                    <div
                        class="ribbon-group"
                        role="group"
                        aria-labelledby="history-group-label">
                        <div class="ribbon-actions">
                            <q-btn
                                flat
                                stack
                                no-caps
                                icon="undo"
                                label="Undo"
                                title="Undo (Ctrl/Cmd+Z)"
                                :disable="
                                    busy ||
                                    !imageContext.canSave ||
                                    !imageContext.canUndo
                                "
                                @click="$emit('editHistory', 'undo')" />
                            <q-btn
                                flat
                                stack
                                no-caps
                                icon="redo"
                                label="Redo"
                                title="Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)"
                                :disable="
                                    busy ||
                                    !imageContext.canSave ||
                                    !imageContext.canRedo
                                "
                                @click="$emit('editHistory', 'redo')" />
                        </div>
                        <div
                            id="history-group-label"
                            class="ribbon-group-label">
                            History
                        </div>
                    </div>
                    <div
                        class="ribbon-group"
                        role="group"
                        aria-labelledby="transform-group-label">
                        <div class="ribbon-actions">
                            <q-btn
                                flat
                                stack
                                no-caps
                                icon="crop"
                                v-if="!imageContext.video"
                                label="Crop"
                                :disable="busy || !cropState.available"
                                :aria-pressed="cropState.active"
                                :color="
                                    cropState.active ? 'primary' : undefined
                                "
                                @click="$emit('crop')" />
                            <q-btn
                                flat
                                stack
                                no-caps
                                icon="photo_size_select_large"
                                v-if="!imageContext.video"
                                label="Resize"
                                :disable="busy || !imageContext.canSave"
                                @click="$emit('editImage', 'resize')" />
                            <q-btn
                                v-for="group in editorTransformGroups"
                                :key="group.label"
                                flat
                                stack
                                no-caps
                                :icon="group.icon"
                                :label="group.label"
                                :disable="busy || !imageContext.canSave">
                                <q-menu>
                                    <q-list
                                        dense
                                        :aria-label="`${group.label} image`">
                                        <q-item
                                            v-for="tool in group.options"
                                            :key="tool.value"
                                            clickable
                                            v-close-popup
                                            role="menuitem"
                                            @click="
                                                $emit('transform', tool.value)
                                            ">
                                            <q-item-section avatar>
                                                <q-icon :name="tool.icon" />
                                            </q-item-section>
                                            <q-item-section>
                                                {{ tool.label }}
                                            </q-item-section>
                                        </q-item>
                                    </q-list>
                                </q-menu>
                            </q-btn>
                        </div>
                        <div
                            id="transform-group-label"
                            class="ribbon-group-label">
                            Transform
                        </div>
                    </div>
                    <div
                        class="ribbon-group"
                        role="group"
                        aria-labelledby="tools-group-label">
                        <div class="ribbon-actions">
                            <q-btn
                                flat
                                stack
                                no-caps
                                icon="brush"
                                v-if="!imageContext.video"
                                label="Draw"
                                :disable="busy || !imageContext.canSave"
                                @click="$emit('editImage', 'draw')" />
                            <q-btn
                                flat
                                stack
                                no-caps
                                :icon="mdiEraser"
                                v-if="!imageContext.video"
                                label="Erase"
                                :disable="busy || !imageContext.canSave"
                                @click="$emit('editImage', 'erase')" />
                            <q-btn
                                v-if="imageContext.video"
                                flat
                                stack
                                no-caps
                                icon="tune"
                                label="Adjust"
                                :disable="!imageContext.canZoom"
                                @click="$emit('videoAdjust')" />
                            <q-btn
                                v-if="imageContext.video"
                                flat
                                stack
                                no-caps
                                icon="photo_camera"
                                label="Capture Frame"
                                :disable="!imageContext.canZoom"
                                @click="$emit('captureFrame')" />
                            <q-btn
                                v-if="!imageContext.video"
                                flat
                                stack
                                no-caps
                                icon="tune"
                                label="Adjust"
                                :disable="busy || !imageContext.canSave">
                                <q-menu>
                                    <q-list
                                        dense
                                        aria-label="Image adjustments">
                                        <q-item
                                            v-for="tool in adjustmentTools"
                                            :key="tool.value"
                                            clickable
                                            v-close-popup
                                            role="menuitem"
                                            @click="
                                                $emit('editImage', tool.value)
                                            ">
                                            <q-item-section avatar>
                                                <q-icon :name="tool.icon" />
                                            </q-item-section>
                                            <q-item-section>
                                                {{ tool.label }}
                                            </q-item-section>
                                        </q-item>
                                    </q-list>
                                </q-menu>
                            </q-btn>
                        </div>
                        <div id="tools-group-label" class="ribbon-group-label">
                            Tools
                        </div>
                    </div>
                </template>
                <div
                    v-if="!imageContext.standard && !imageContext.video"
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="data-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="attach_file"
                            label="Attach Metadata"
                            :disable="busy || !hasActiveWidget"
                            @click="$emit('attachMetadata')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="file_download"
                            label="Export Data"
                            :disable="
                                busy ||
                                !!imageContext.exportingNumerical ||
                                !imageContext.canExportNumerical
                            "
                            title="Export full-resolution numerical values in the current scaling and band">
                            <q-menu>
                                <q-list
                                    dense
                                    aria-label="Numerical export scope">
                                    <q-item
                                        clickable
                                        v-close-popup
                                        role="menuitem"
                                        @click="
                                            $emit('exportNumerical', false)
                                        ">
                                        <q-item-section>
                                            Whole image…
                                        </q-item-section>
                                    </q-item>
                                    <q-item
                                        clickable
                                        v-close-popup
                                        role="menuitem"
                                        :disable="!regionState.selected"
                                        @click="$emit('exportNumerical', true)">
                                        <q-item-section>
                                            Selected polygon…
                                        </q-item-section>
                                    </q-item>
                                </q-list>
                            </q-menu>
                        </q-btn>
                    </div>
                    <div id="data-group-label" class="ribbon-group-label">
                        Data
                    </div>
                </div>
            </template>
            <template v-if="activeTab === 'analysis-tools' && hasAnalysisTools">
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="statistics-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            v-if="!imageContext.standard && !imageContext.video"
                            icon="bar_chart"
                            label="Statistics"
                            :disable="!hasActiveStatistics"
                            @click="$emit('statistics')" />
                        <q-btn
                            v-if="!imageContext.standard && !imageContext.video"
                            flat
                            stack
                            no-caps
                            icon="insert_chart"
                            label="Histogram"
                            :disable="!hasSliceImage"
                            @click="$emit('histogram')" />
                    </div>
                    <div id="statistics-group-label" class="ribbon-group-label">
                        Statistics
                    </div>
                </div>
                <div
                    v-if="!imageContext.standard && !imageContext.video"
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="regions-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="polyline"
                            label="Polygon"
                            :disable="!regionState.available"
                            :aria-pressed="regionState.drawing"
                            :color="regionState.drawing ? 'primary' : undefined"
                            @click="$emit('polygon')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="folder_open"
                            label="Polygons"
                            :disable="!regionState.available"
                            @click="$emit('managePolygons')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="deselect"
                            label="Clear Region"
                            :disable="
                                !regionState.available ||
                                (!regionState.selected && !regionState.drawing)
                            "
                            @click="$emit('clearRegion')" />
                    </div>
                    <div id="regions-group-label" class="ribbon-group-label">
                        Regions
                    </div>
                </div>
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="explore-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            v-if="!imageContext.standard && !imageContext.video"
                            icon="content_cut"
                            label="Slice"
                            :disable="
                                !(
                                    hasSliceImage ||
                                    (imageContext.video && imageContext.canZoom)
                                )
                            "
                            :aria-pressed="sliceModeActive"
                            :color="sliceModeActive ? 'primary' : undefined"
                            @click="$emit('slice')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="straighten"
                            label="Measure"
                            :disable="busy || !regionState.available">
                            <q-menu>
                                <q-list dense aria-label="Measurement tools">
                                    <q-item
                                        v-for="tool in measurementTools"
                                        :key="tool.value"
                                        clickable
                                        v-close-popup
                                        role="menuitem"
                                        @click="$emit('measure', tool.value)">
                                        <q-item-section avatar>
                                            <q-icon :name="tool.icon" />
                                        </q-item-section>
                                        <q-item-section>
                                            {{ tool.label }}
                                        </q-item-section>
                                    </q-item>
                                    <q-separator />
                                    <q-item
                                        clickable
                                        v-close-popup
                                        role="menuitem"
                                        @click="$emit('measure', undefined)">
                                        <q-item-section>
                                            Close measurement
                                        </q-item-section>
                                    </q-item>
                                </q-list>
                            </q-menu>
                        </q-btn>
                    </div>
                    <div id="explore-group-label" class="ribbon-group-label">
                        Explore
                    </div>
                </div>
                <div
                    class="ribbon-group"
                    role="group"
                    aria-labelledby="analysis-zoom-group-label">
                    <div class="ribbon-actions">
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="zoom_in"
                            label="Zoom In"
                            :disable="
                                !imageContext.canZoom ||
                                (imageContext.zoom ?? 1) >= MAX_IMAGE_ZOOM
                            "
                            @click="$emit('zoom', 'in')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="zoom_out"
                            label="Zoom Out"
                            :disable="
                                !imageContext.canZoom ||
                                (imageContext.zoom ?? 1) <= 1
                            "
                            @click="$emit('zoom', 'out')" />
                        <q-btn
                            flat
                            stack
                            no-caps
                            icon="fit_screen"
                            label="Fit"
                            :disable="!imageContext.canZoom"
                            @click="$emit('zoom', 'fit')" />
                    </div>
                    <div
                        id="analysis-zoom-group-label"
                        class="ribbon-group-label">
                        Zoom
                    </div>
                </div>
            </template>
            <div
                v-if="activeTab === 'home'"
                class="ribbon-group"
                role="group"
                aria-labelledby="settings-group-label">
                <div class="ribbon-actions">
                    <q-btn
                        flat
                        stack
                        no-caps
                        icon="settings"
                        label="Settings"
                        @click="$emit('settings')" />
                </div>
                <div id="settings-group-label" class="ribbon-group-label">
                    Settings
                </div>
            </div>
            <div
                v-if="activeTab === 'home'"
                class="ribbon-group"
                role="group"
                aria-labelledby="help-group-label">
                <div class="ribbon-actions">
                    <q-btn
                        flat
                        stack
                        no-caps
                        icon="help_outline"
                        label="Help"
                        @click="$emit('help')" />
                    <q-btn
                        flat
                        stack
                        no-caps
                        icon="info_outline"
                        label="About"
                        @click="$emit('about')" />
                </div>
                <div id="help-group-label" class="ribbon-group-label">Help</div>
            </div>
            <div
                v-if="development && activeTab === 'home'"
                class="ribbon-group"
                role="group"
                aria-labelledby="developer-group-label">
                <div class="ribbon-actions">
                    <q-btn
                        flat
                        stack
                        no-caps
                        icon="code"
                        label="Developer Tools"
                        @click="openDeveloperTools" />
                </div>
                <div id="developer-group-label" class="ribbon-group-label">
                    Developer
                </div>
            </div>
            <div
                v-for="group in extraGroups"
                :key="group.key"
                class="ribbon-group"
                role="group"
                :aria-label="group.label">
                <div class="ribbon-actions">
                    <q-btn
                        v-for="button in group.buttons"
                        :key="button.key"
                        flat
                        stack
                        no-caps
                        :icon="button.icon ?? 'extension'"
                        :label="button.label"
                        :disable="pluginButtonDisabled(button)"
                        @click="
                            $emit('pluginAction', button.pluginId, button.id)
                        " />
                </div>
                <div class="ribbon-group-label">{{ group.label }}</div>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { mdiEraser } from "@quasar/extras/mdi-v7";
import { computed, ref, toRefs, watch } from "vue";
import type { Scaling, RibbonButton } from "@nova/plugin-sdk";
import {
    ribbonButtonMatchesImage,
    ribbonTabMatchesImage
} from "../../types/ribbon";
import WindowRibbonGroup from "@/components/workspace/WindowRibbonGroup.vue";
import { MAX_IMAGE_ZOOM } from "@/constants/image-view";
import type { ImagePluginStatus } from "@/types/image";
import { imageEditorTools, type ImageEditorTool } from "@/types/image-edit";
import type { MeasurementTool } from "@/types/measurement";
import type { RegionState } from "@/types/region";
import { scalingOptions, type ScalingState } from "@/types/scaling";
import type { ImageContext } from "@/types/workspace";

const props = defineProps<{
    busy: boolean;

    hasWorkspace: boolean;

    pluginStatus: ImagePluginStatus | null;

    imageContext: ImageContext;

    hasActiveWidget: boolean;

    hasSliceImage: boolean;

    hasActiveStatistics: boolean;

    axesActive: boolean;

    pixelValuesActive: boolean;

    sliceModeActive: boolean;

    cropState: {
        available: boolean;

        active: boolean;
    };

    regionState: RegionState;

    scalingState: ScalingState;
}>();

defineEmits<{
    measure: [tool: MeasurementTool | undefined];

    exportNumerical: [selected: boolean];

    histogram: [];

    managePolygons: [];

    compare: [];

    newWorkspace: [];

    openWorkspace: [];

    saveWorkspace: [];

    openImage: [];

    saveImage: [];

    colorScale: [];

    settings: [];

    about: [];

    help: [];

    pluginAction: [pluginId: string, actionId: string];

    metadata: [];

    axes: [];

    pixelValues: [];

    statistics: [];

    crop: [];

    polygon: [];

    clearRegion: [];

    slice: [];

    attachMetadata: [];

    arrangeWindows: [action: import("@/types/window-layout").WindowArrangement];

    videoAdjust: [];

    captureFrame: [];

    editHistory: [direction: "undo" | "redo"];

    editImage: [tool: ImageEditorTool];

    zoom: [action: "in" | "out" | "fit"];

    scaling: [value: Scaling];

    transform: [value: import("@/types/image-edit").ImageTransform];
}>();

const { imageContext, pluginStatus } = toRefs(props);
const development = import.meta.env.DEV;

const adjustmentTools = imageEditorTools.filter(
    tool => !["draw", "erase", "resize"].includes(tool.value)
);

const editorTransformGroups = [
    {
        label: "Rotate",
        icon: "rotate_right",
        options: [
            { value: "rotate-left", label: "Rotate Left", icon: "rotate_left" },
            {
                value: "rotate-right",
                label: "Rotate Right",
                icon: "rotate_right"
            }
        ]
    },
    {
        label: "Flip",
        icon: "flip",
        options: [
            {
                value: "flip-horizontal",
                label: "Flip Horizontal",
                icon: "flip"
            },
            {
                value: "flip-vertical",
                label: "Flip Vertical",
                icon: "swap_vert"
            }
        ]
    }
] as const;

const measurementTools: {
    value: MeasurementTool;
    label: string;
    icon: string;
}[] = [
    { value: "distance", label: "Distance", icon: "straighten" },
    { value: "angle", label: "Angle", icon: "square_foot" },
    { value: "area", label: "Area", icon: "pentagon" }
];

const activeTab = ref("home");

/** Scientific inspection and geometry tools are hidden for standard images and videos. */
const hasAnalysisTools = computed(
    () =>
        imageContext.value.available &&
        !imageContext.value.standard &&
        !imageContext.value.video
);

const hasImageDecoders = computed(
    () =>
        pluginStatus.value?.plugins.some(
            plugin =>
                plugin.extensions.length ||
                plugin.filenamePrefixes?.length ||
                plugin.filenames?.length
        ) ?? false
);

const pluginTabs = computed(() =>
    (pluginStatus.value?.plugins ?? []).flatMap(plugin =>
        (plugin.ribbon?.tabs ?? [])
            .filter(
                tab =>
                    tab.id !== "home" &&
                    ribbonTabMatchesImage(
                        tab,
                        props.imageContext.activeImage,
                        !!props.imageContext.processingChain
                    ) &&
                    tab.groups.some(group => group.buttons.length > 0)
            )
            .map(tab => ({ key: `${plugin.id}:${tab.id}`, label: tab.label }))
    )
);

const ribbonGroups = computed(() =>
    (pluginStatus.value?.plugins ?? []).flatMap(plugin =>
        (plugin.ribbon?.tabs ?? []).flatMap(tab =>
            tab.groups
                .filter(group => group.buttons.length > 0)
                .map(group => ({
                    key: `${plugin.id}:${tab.id}:${group.id}`,
                    id: group.id,
                    tab: tab.id === "home" ? "home" : `${plugin.id}:${tab.id}`,
                    label: group.label,
                    buttons: group.buttons.map(button => ({
                        ...button,
                        pluginId: plugin.id,
                        key: `${plugin.id}:${button.id}`
                    }))
                }))
        )
    )
);

const extraGroups = computed(() =>
    ribbonGroups.value.filter(
        group =>
            group.tab === activeTab.value &&
            !(
                activeTab.value === "home" &&
                ["file", "image"].includes(group.id)
            )
    )
);

watch(hasAnalysisTools, available => {
    if (!available && activeTab.value === "analysis-tools") {
        activeTab.value = imageContext.value.available ? "image-tools" : "home";
    }
});

watch(
    () => imageContext.value.available,
    available => {
        if (!available && activeTab.value === "image-tools") {
            activeTab.value = "home";
        }
    }
);

// Contributions can disappear after plugin reload; never leave an empty tab selected.
watch(pluginTabs, tabs => {
    if (
        activeTab.value.includes(":") &&
        !tabs.some(tab => tab.key === activeTab.value)
    ) {
        activeTab.value = "home";
    }
});

/** Open the native inspector on demand through the development-gated IPC handler. */
async function openDeveloperTools() {
    await window.windowControls?.openDeveloperTools();
}

/**
 * Enable plugin actions only when their declared source requirements match.
 *
 * @param button - Manifest action whose availability is being evaluated.
 * @returns Whether the action is unavailable for the active image window.
 */
function pluginButtonDisabled(button: RibbonButton): boolean {
    return (
        props.busy ||
        !!(button.requiresWorkspace && !props.hasWorkspace) ||
        !ribbonButtonMatchesImage(
            button,
            props.imageContext.activeImage,
            !!props.imageContext.processingChain
        )
    );
}

/**
 * Select plugin contributions targeting a built-in Home ribbon group.
 *
 * @param groupId - Identifier of the ribbon or settings group.
 * @returns Selected plugin contributions targeting a built-in Home ribbon
 * group.
 */
function homeButtons(groupId: string) {
    return ribbonGroups.value
        .filter(group => group.tab === "home" && group.id === groupId)
        .flatMap(group => group.buttons);
}
</script>

<style scoped>
.ribbon {
    flex-shrink: 0;
    background: var(--nova-surface);
    border-bottom: 1px solid var(--nova-border);
    position: relative;
    z-index: 5;
}

.ribbon-tabs {
    min-height: 30px;
    color: var(--nova-accent-text);
}

.ribbon-tabs :deep(.q-tab) {
    min-height: 30px;
    padding: 0 12px;
}

.ribbon-tabs :deep(.q-tab__label) {
    font-size: 12px;
}

.ribbon-content {
    display: flex;
    gap: 8px;
    border-top: 1px solid var(--nova-border);
    padding: 4px 12px 3px;
    overflow-x: auto;
}

.ribbon-group {
    flex-shrink: 0;
    display: inline-flex;
    flex-direction: column;
    border-right: 1px solid var(--nova-border);
    padding-right: 8px;
}

.ribbon-actions {
    display: flex;
    min-height: 50px;
}

.ribbon-actions :deep(.q-btn) {
    min-width: 52px;
    padding: 4px 8px;
    font-size: 11px;
    line-height: 1.3;
    color: var(--nova-accent-text);
}

.ribbon-actions :deep(.q-btn .q-icon) {
    font-size: 22px;
}

.ribbon-group-label {
    text-align: center;
    font-size: 10px;
    color: var(--nova-muted);
    padding-top: 2px;
}
</style>
