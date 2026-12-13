<template>
    <section class="image-workspace" aria-label="Image workspace">
        <div
            v-if="exportingNumerical"
            class="numerical-export-progress"
            role="status"
            aria-label="Numerical export progress">
            <q-spinner size="22px" />
            <span>
                {{
                    cancellingNumerical
                        ? "Cancelling export…"
                        : `Exporting numerical data… ${numericalExportPercent}%`
                }}
            </span>
            <q-btn
                flat
                dense
                no-caps
                label="Cancel Export"
                :disable="cancellingNumerical"
                @click="cancelNumericalExport" />
        </div>
        <HistogramDialog
            v-if="histogramOpen"
            :images="histogramImages"
            @close="histogramOpen = false" />
        <NamedPolygonsDialog
            v-if="namedPolygons.manager.value"
            :widget="namedPolygons.manager.value"
            :error="namedPolygons.error.value"
            @close="namedPolygons.close"
            @select="selectSavedPolygon"
            @rename="renameSavedPolygon"
            @remove="removeSavedPolygon" />
        <ImageComparisonDialog
            v-if="comparisonOpen"
            :images="comparisonImages"
            :active-id="activeId"
            @close="comparisonOpen = false" />
        <VideoAdjustDialog
            v-if="videoAdjustment"
            :appearance="
                videoAdjustment.widget.videoAppearance ??
                defaultVideoAppearance()
            "
            :preview="videoAdjustment.preview"
            @close="videoAdjustment = undefined"
            @apply="applyVideoAdjustment" />
        <ImageEditorDialog
            v-if="editorSession"
            :image="editorSession.image"
            :initial-tool="editorSession.tool"
            :saving="editorSaving"
            :save-error="editorError"
            @close="editorSession = undefined"
            @apply="applyEditor" />
        <div class="workspace-stage">
            <div ref="canvas" class="image-canvas">
                <div v-if="!windows.length" class="canvas-empty">
                    <q-icon
                        :name="activeWorkspace ? 'image' : 'description'"
                        size="48px" />
                    <p v-if="!activeWorkspace">
                        Add images to get started. Workspace → Save keeps your
                        layout for later.
                    </p>
                    <p v-else>
                        Add images or drop files here. Use Workspace → Save when
                        you want to keep your layout.
                    </p>
                </div>
                <div
                    v-if="snapPreview"
                    class="snap-preview"
                    aria-label="Window snap preview"
                    :style="snapPreviewStyle" />
                <ImageWidget
                    v-for="widget in windows"
                    :key="widget.id"
                    :widget="widget"
                    :linkable="!widget.graph"
                    @toggle-link="toggleLink(widget)"
                    :active="activeId === widget.id"
                    :bounds="bounds"
                    @activate="activate(widget)"
                    @minimize="widget.minimized = true"
                    @close="close(widget)"
                    @toggle-maximize="toggleMaximize(widget)"
                    @move-start="startGesture($event, widget, 'move')"
                    @resize-start="
                        (event, edge) => startGesture(event, widget, edge)
                    "
                    @gesture-move="moveGesture"
                    @gesture-end="endGesture"
                    @move-key="moveWithKeyboard($event, widget)"
                    @resize-key="resizeWithKeyboard($event, widget)">
                    <div class="image-area">
                        <div class="widget-content">
                            <div
                                v-if="widget.loading"
                                class="column items-center q-gutter-md"
                                role="status"
                                aria-live="polite">
                                <q-spinner color="primary" size="40px" />
                                <span>
                                    {{
                                        widget.graph
                                            ? "Loading slice…"
                                            : "Loading image…"
                                    }}
                                    <template
                                        v-if="
                                            loadingPercent[
                                                widget.image.path
                                            ] !== undefined
                                        ">
                                        {{ loadingPercent[widget.image.path] }}%
                                    </template>
                                </span>
                            </div>
                            <VideoView
                                :ref="value => setVideoRef(widget.id, value)"
                                v-else-if="widget.image.media?.kind === 'video'"
                                :image="widget.image"
                                :minimized="widget.minimized"
                                :navigation="widget.navigation"
                                :appearance="widget.videoAppearance"
                                :inspect="!!widget.pixelValuesEnabled"
                                @navigation="updateView(widget, $event)"
                                @ready="widget.videoReady = $event"
                                :speed="widget.videoSpeed ?? 1"
                                :loop="!!widget.videoLoop"
                                @speed="widget.videoSpeed = $event"
                                @loop="widget.videoLoop = $event"
                                @metadata="setVideoMetadata(widget, $event)" />
                            <LineGraph
                                v-else-if="widget.graph?.data"
                                :data="widget.graph.data" />
                            <ImageSliceView
                                v-else-if="widget.image.previewDataUrl"
                                :image="widget.image"
                                :measurement="
                                    activeId === widget.id
                                        ? measurementTool
                                        : undefined
                                "
                                @close-measurement="measurementTool = undefined"
                                @dimensions="
                                    Object.assign(widget.image, $event)
                                "
                                :linked="!!widget.linked"
                                :navigation="widget.navigation"
                                :linked-pixel="
                                    widget.linked && supportsLinkedSlice(widget)
                                        ? linkedPixel
                                        : undefined
                                "
                                @pixel-hover="updatePixel(widget, $event)"
                                :linked-slice="
                                    widget.linked && supportsLinkedSlice(widget)
                                        ? linkedSlice
                                        : undefined
                                "
                                @slice-preview="updateSlice(widget, $event)"
                                :linked-cursor="
                                    widget.linked ? linkedCursor : undefined
                                "
                                @navigation="updateView(widget, $event)"
                                @link-cursor="updateCursor(widget, $event)"
                                :preview-url="widget.colorPreviewDataUrl"
                                :enabled="
                                    !!widget.sliceEnabled &&
                                    !isStandardImage(widget.image) &&
                                    !widget.cropping
                                "
                                :inspect="
                                    !!widget.pixelValuesEnabled &&
                                    !widget.cropping
                                "
                                :axes="
                                    !!widget.axesEnabled &&
                                    !isStandardImage(widget.image)
                                "
                                :drawing="
                                    !!widget.polygonDrawing &&
                                    !widget.cropping &&
                                    !isStandardImage(widget.image)
                                "
                                :cropping="!!widget.cropping"
                                @axis-select="
                                    selectAxisCoordinate(widget, $event)
                                "
                                @crop="cropImage(widget, $event)"
                                @cancel-crop="widget.cropping = false"
                                :polygon="
                                    isStandardImage(widget.image)
                                        ? undefined
                                        : widget.region
                                "
                                :focus-drawing="activeId === widget.id"
                                :polygon-preview="
                                    linkedPolygons.previewFor(widget)
                                "
                                @polygon-preview="
                                    linkedPolygons.preview(widget, $event)
                                "
                                @region="selectRegion(widget, $event)"
                                @cancel-region="
                                    linkedPolygons.setMode(widget, false)
                                "
                                @slice="
                                    createSliceGraph(widget.image, $event)
                                " />
                            <p v-else>
                                {{
                                    widget.error ??
                                    "This plugin did not provide an image preview."
                                }}
                            </p>
                        </div>
                        <ImageStatisticsPanel
                            v-if="
                                widget.statisticsOpen &&
                                !isStandardImage(widget.image)
                            "
                            :widget="widget"
                            :statistics="displayStatistics(widget)"
                            :comparisons="linkedPolygons.members(widget)"
                            :label="statisticsLabel(widget)"
                            @close="widget.statisticsOpen = false" />
                    </div>
                    <ImageMetadataPanel
                        v-if="widget.metadataOpen"
                        :widget="widget"
                        @close="widget.metadataOpen = false"
                        @select-axes="selectMetadataAxes(widget, $event)"
                        @select-band="selectRasterBand(widget, $event)" />
                </ImageWidget>
            </div>
        </div>
        <div class="window-tray" aria-label="Minimized image windows">
            <q-btn
                v-for="widget in windows.filter(item => item.minimized)"
                :key="widget.id"
                flat
                dense
                no-caps
                icon="image"
                :label="widget.image.name"
                :title="`Restore ${widget.image.name}`"
                @click="restore(widget)" />
        </div>
    </section>
    <ColorScaleDialog
        :open="!!colorScaleTarget"
        :scale="colorScaleTarget?.colorScale"
        :source-values="!!colorScaleTarget?.image.supportsSourceColorScale"
        @apply="applyColorScale"
        @cancel="cancelColorScale" />
</template>

<script setup lang="ts">
import {
    ref,
    reactive,
    watch,
    computed,
    onMounted,
    onBeforeUnmount
} from "vue";
import type { PolygonPoint, MetadataAttachment } from "@nova/plugin-sdk";
import LineGraph from "@/components/charts/LineGraph.vue";
import ImageComparisonDialog from "@/components/comparison/ImageComparisonDialog.vue";
import HistogramDialog from "@/components/histogram/HistogramDialog.vue";
import ColorScaleDialog from "@/components/image/ColorScaleDialog.vue";
import ImageEditorDialog from "@/components/image/ImageEditorDialog.vue";
import ImageSliceView from "@/components/image/ImageSliceView.vue";
import NamedPolygonsDialog from "@/components/image/NamedPolygonsDialog.vue";
import ImageMetadataPanel from "@/components/panels/ImageMetadataPanel.vue";
import ImageStatisticsPanel from "@/components/panels/ImageStatisticsPanel.vue";
import VideoAdjustDialog from "@/components/video/VideoAdjustDialog.vue";
import VideoView from "@/components/video/VideoView.vue";
import ImageWidget from "@/components/workspace/ImageWidget.vue";
import { useColorScale } from "@/composables/useColorScale";
import { useImageEditHistory } from "@/composables/useImageEditHistory";
import { useImageProcessing } from "@/composables/useImageProcessing";
import { useImageStatistics } from "@/composables/useImageStatistics";
import { useLinkedImages } from "@/composables/useLinkedImages";
import { useLinkedPolygons } from "@/composables/useLinkedPolygons";
import { useNamedPolygons } from "@/composables/useNamedPolygons";
import { widgetWindowSize } from "@/composables/useSettings";
import { useVideoHistory } from "@/composables/useVideoHistory";
import { useWidgetGestures } from "@/composables/useWidgetGestures";
import { useWindowLayout } from "@/composables/useWindowLayout";
import { activeWorkspace } from "@/composables/useWorkspace";
import {
    MIN_IMAGE_ZOOM,
    MAX_IMAGE_ZOOM,
    ZOOM_STEP_FACTOR
} from "@/constants/image-view";
import { MAX_METADATA_FILES_PER_IMAGE } from "@/constants/import-limits";
import { CASCADE_OFFSET_PX } from "@/constants/window-layout";
import { validateColorScale } from "@/types/color-scale";
import type { ImageInfo } from "@/types/image";
import type { ImageEditorTool } from "@/types/image-edit";
import { isStandardImage, type ImageTransform } from "@/types/image-edit";
import { DEFAULT_IMAGE_VIEW } from "@/types/image-link";
import type { ImageWindow } from "@/types/image-window";
import type { MeasurementTool } from "@/types/measurement";
import type { RegionState } from "@/types/region";
import type { ScalingState } from "@/types/scaling";
import {
    defaultVideoAppearance,
    type VideoAppearance
} from "@/types/video-view";
import type {
    ImageContext,
    ImageWorkspaceAPI,
    RestoredImageWindow,
    SavedImageWindow
} from "@/types/workspace";
import {
    applyAxisSelection,
    chooseAxis,
    resetAxisSelection
} from "@/utils/axis-selection";
import { colorizePreview } from "@/utils/color-scale";
import { undoShortcut } from "@/utils/edit-history";
import { rasterizeSvg } from "@/utils/image-export";
import { supportsLinkedSlice, combineSlices } from "@/utils/linked-slices";
import {
    metadataAxesCandidates,
    resolveMetadataAxes
} from "@/utils/metadata-axes";
import { previewRegionStatistics } from "@/utils/region-statistics";
import { sliceAxes, slicePosition } from "@/utils/slice-axes";
import { regionRect } from "@/utils/window-geometry";
import { fitWindow } from "@/utils/window-geometry.ts";

/** Repeat the initial diagonal placement after this many newly opened windows. */
const INITIAL_CASCADE_POSITIONS = 8;
const INITIAL_WINDOW_INSET_PX = 16;

const emit = defineEmits<{
    change: [windows: SavedImageWindow[]];

    activeChange: [available: boolean];

    imageContextChange: [context: ImageContext];

    regionChange: [state: RegionState];

    cropChange: [
        state: {
            available: boolean;

            active: boolean;
        }
    ];

    statisticsChange: [available: boolean];

    sliceChange: [available: boolean];

    sliceModeChange: [enabled: boolean];

    pixelValuesChange: [enabled: boolean];

    axesChange: [enabled: boolean];

    scalingChange: [state: ScalingState];

    scalingError: [message: string];

    metadataError: [message: string];

    numericalExported: [path: string];
}>();

const savingImage = ref(false);
const exportingNumerical = ref(false);
const numericalExportPercent = ref(0);
const cancellingNumerical = ref(false);
const canvas = ref<HTMLDivElement>();
const windows = ref<ImageWindow[]>([]);
const measurementTool = ref<MeasurementTool>();
const loadingPercent = ref<Record<string, number>>({});
let stopLoadProgress: (() => void) | undefined;
const histogramOpen = ref(false);
const comparisonOpen = ref(false);

const {
    linkedCursor,
    linkedPixel,
    updatePixel,
    linkedSlice,
    toggleLink,
    updateView,
    updateCursor,
    updateSlice
} = useLinkedImages(windows);

const bounds = reactive({ width: 0, height: 0 });
const activeId = ref<number>();

const {
    statisticsLabel,
    displayStatistics,
    initializePreviewStatistics,
    refreshRegion
} = useImageStatistics(windows);

const videoHistory = useVideoHistory();

const videoViews = new Map<
    number,
    { captureFrame(adjusted?: boolean): { png: string; time: number } }
>();

const videoAdjustment = ref<{ widget: ImageWindow; preview: string }>();
let attachingMetadata = false;

const editHistory = useImageEditHistory(windows, (widget, image, name) =>
    replaceEditedImage(widget, image, name, false)
);

const editorSession = ref<{
    widget: ImageWindow;
    image: ImageInfo;
    tool: ImageEditorTool;
}>();

const editorSaving = ref(false);
const editorError = ref("");
let sequence = 0;
let zIndex = 0;

const histogramImages = computed(() => {
    const source = activeWidget.value;
    if (!source || !supportsLinkedSlice(source)) {
        return [];
    }
    return [
        source,
        ...windows.value.filter(
            widget =>
                widget !== source &&
                source.linked &&
                widget.linked &&
                supportsLinkedSlice(widget)
        )
    ];
});

const comparisonImages = computed(() =>
    windows.value.filter(
        widget =>
            !widget.loading &&
            !widget.error &&
            !widget.graph &&
            widget.image.media?.kind !== "video" &&
            !!widget.image.previewDataUrl
    )
);

const activeWidget = computed(() =>
    windows.value.find(
        widget => widget.id === activeId.value && !widget.minimized
    )
);

// These composables consume the active-window computed ref, so initialize
// them with derived state rather than before the reactive inputs exist.
const windowLayout = useWindowLayout(windows, activeWidget, bounds, activate);
const arrangeWindows = windowLayout.arrange;

const snapPreviewStyle = computed(() => ({
    left: snapPreview.value === "right" ? "50%" : "0",
    top: "0",
    width: snapPreview.value === "maximize" ? "100%" : "50%",
    height: "100%"
}));

const { colorScaleTarget, openColorScale, cancelColorScale, applyColorScale } =
    useColorScale(windows, activeWidget, message =>
        emit("scalingError", message)
    );

const namedPolygons = useNamedPolygons(
    windows,
    activeWidget,
    refreshRegion,
    clearRegion
);

const linkedPolygons = useLinkedPolygons(
    windows,
    namedPolygons.record,
    refreshRegion
);

const {
    startGesture,
    moveGesture,
    endGesture,
    moveWithKeyboard,
    resizeWithKeyboard,
    isGesturing,
    snapPreview
} = useWidgetGestures(
    canvas,
    windows,
    bounds,
    activate,
    () => emit("change", snapshot()),
    windowLayout.snap
);

const { cropImage, createSliceGraph, setScaling } = useImageProcessing({
    windows,
    activeWidget,
    add,
    complete,
    fail,
    refreshMetadataAxes,
    refreshRegion,
    onError: message => emit("scalingError", message)
});

const canSlice = computed(
    () =>
        !!activeWidget.value &&
        !activeWidget.value.loading &&
        !activeWidget.value.graph &&
        !!activeWidget.value.image.previewDataUrl
);

const hasStatistics = computed(() => {
    const widget = activeWidget.value;

    return (
        !!widget &&
        !widget.graph &&
        !widget.loading &&
        (!!widget.region ||
            !!widget.wholeStatisticsBusy ||
            !!widget.previewStatisticsError ||
            (!!displayStatistics(widget) &&
                Object.keys(displayStatistics(widget)!).length > 0))
    );
});

watch(activeId, () => {
    measurementTool.value = undefined;
});

watch(
    () => ({
        available: canSlice.value && !!activeWidget.value?.image.supportsCrop,
        active: !!activeWidget.value?.cropping
    }),
    state => emit("cropChange", state),
    { immediate: true }
);

watch(
    () => ({
        available: canSlice.value,
        drawing: !!activeWidget.value?.polygonDrawing,
        selected: !!activeWidget.value?.region
    }),
    state => emit("regionChange", state),
    { immediate: true }
);

watch(
    () => {
        const widget = activeWidget.value;
        const source = widget?.graph?.source ?? widget?.image;

        return {
            processingChain:
                widget && !widget.graph && !widget.loading && !widget.error
                    ? (source?.processingChain ?? null)
                    : null,
            activeImage:
                widget &&
                !widget.graph &&
                !widget.loading &&
                !widget.error &&
                source?.path
                    ? {
                          path: source.path,
                          pluginId: source.pluginId,
                          ...(source.productType && {
                              productType: source.productType
                          }),
                          ...(!(source.rasterBand === undefined) && {
                              band: source.rasterBand
                          })
                      }
                    : null,
            canExportNumerical:
                !!widget &&
                !widget.loading &&
                !widget.graph &&
                !widget.error &&
                !!source?.supportsNumericalExport &&
                !exportingNumerical.value,
            exportingNumerical: exportingNumerical.value,
            canSave:
                !!widget &&
                !widget.graph &&
                !widget.loading &&
                !widget.error &&
                !!widget.image.path &&
                !savingImage.value,
            available: !!widget,
            windowLayout: windowLayout.state.value,
            canCompare: comparisonImages.value.length >= 2,
            video: source?.media?.kind === "video",
            ...(source?.media?.kind === "video"
                ? videoHistory.state(widget)
                : editHistory.state(widget)),
            canZoom: canSlice.value || !!widget?.videoReady,
            zoom: widget?.navigation?.zoom ?? 1,
            scientific: !!source?.imageTab,
            standard: !!source && !widget?.graph && isStandardImage(source),
            tabLabel: source?.imageTab ?? source?.pluginName ?? "Processing"
        };
    },
    context => emit("imageContextChange", context),
    { immediate: true }
);

watch(
    () =>
        ({
            options: activeWidget.value?.image.scalingOptions ?? [],
            value: activeWidget.value?.image.scaling ?? "amplitude",
            loading: !!activeWidget.value?.loading
        }) as ScalingState,
    state => emit("scalingChange", state),
    { immediate: true, deep: true }
);

watch(
    () => !!activeWidget.value?.axesEnabled,
    enabled => emit("axesChange", enabled),
    { immediate: true }
);

watch(
    () => !!activeWidget.value?.pixelValuesEnabled,
    enabled => emit("pixelValuesChange", enabled),
    { immediate: true }
);

watch(
    () => !!activeWidget.value?.sliceEnabled,
    enabled => emit("sliceModeChange", enabled),
    { immediate: true }
);

watch(canSlice, available => emit("sliceChange", available), {
    immediate: true
});

watch(hasStatistics, available => emit("statisticsChange", available), {
    immediate: true
});

watch(
    () => !!activeWidget.value && !activeWidget.value.graph,
    available => emit("activeChange", available),
    {
        immediate: true
    }
);

watch(
    snapshot,
    value => {
        if (!isGesturing()) {
            emit("change", value);
        }
    },
    { deep: true }
);

/** Open saved regions only for images that offer scientific polygon analysis. */
function managePolygons() {
    if (
        canSlice.value &&
        activeWidget.value &&
        !isStandardImage(activeWidget.value.image) &&
        activeWidget.value.image.media?.kind !== "video"
    ) {
        namedPolygons.open();
    }
}

/** Show distributions for the active image and its ready linked scientific peers. */
function showHistograms() {
    if (histogramImages.value.length) {
        histogramOpen.value = true;
    }
}

/** Open visual comparison for ready still images, preferring the active source. */
function compareImages() {
    if (comparisonImages.value.length >= 2) {
        comparisonOpen.value = true;
    }
}

/**
 * Reselect saved polygons across the current linked group without duplicating
 * library entries.
 *
 * @param id - Stable identifier of the target window, item, or request.
 */
function selectSavedPolygon(id: string) {
    const widget = namedPolygons.manager.value;
    const polygon = widget?.polygons?.find(polygon => polygon.id === id);
    if (widget?.linked && polygon) {
        try {
            linkedPolygons.commit(widget, polygon.points, polygon);
            namedPolygons.error.value = "";
        } catch (cause) {
            namedPolygons.error.value =
                cause instanceof Error ? cause.message : String(cause);
        }
    } else {
        namedPolygons.select(id);
    }
}

/**
 * Keep names consistent across matching saved copies in the current link
 * group.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @param name - Display name or stable key used to identify the target.
 */
function renameSavedPolygon(id: string, name: string) {
    const widget = namedPolygons.manager.value;
    if (!widget) {
        return;
    }
    try {
        linkedPolygons.rename(widget, id, name);
        namedPolygons.error.value = "";
    } catch (cause) {
        namedPolygons.error.value =
            cause instanceof Error ? cause.message : String(cause);
    }
}

/**
 * Delete matching saved linked copies, leaving unrelated polygon entries
 * unchanged.
 *
 * @param id - Stable identifier of the target window, item, or request.
 */
async function removeSavedPolygon(id: string) {
    const widget = namedPolygons.manager.value;
    if (widget) {
        await linkedPolygons.remove(widget, id, target =>
            clearRegion(target, false)
        );
        namedPolygons.error.value = "";
    }
}

/**
 * Keep handles to decoded players without serializing DOM references into
 * workspaces.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @param value - Untrusted or current value to validate or transform.
 */
function setVideoRef(id: number, value: unknown) {
    if (
        value &&
        typeof (value as { captureFrame?: unknown }).captureFrame === "function"
    ) {
        videoViews.set(
            id,
            value as {
                captureFrame(adjusted?: boolean): { png: string; time: number };
            }
        );
    } else {
        videoViews.delete(id);
    }
}

/** Preview current-frame display adjustments without rewriting the source movie. */
function adjustVideo() {
    const widget = activeWidget.value;
    if (!widget || widget.image.media?.kind !== "video") {
        return;
    }
    try {
        const frame = videoViews.get(widget.id)?.captureFrame(false);
        if (frame) {
            videoAdjustment.value = { widget, preview: frame.png };
        }
    } catch (cause) {
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : String(cause)
        );
    }
}

/**
 * Commit one video viewing edit to its independent history.
 *
 * @param appearance - Display adjustments applied without changing source
 * samples.
 */
function applyVideoAdjustment(appearance: VideoAppearance) {
    if (
        videoAdjustment.value &&
        windows.value.includes(videoAdjustment.value.widget)
    ) {
        videoHistory.change(videoAdjustment.value.widget, appearance);
    }
    videoAdjustment.value = undefined;
}

/** Persist an adjusted frame as a new ordinary image with its source time in the title. */
async function captureVideoFrame() {
    const widget = activeWidget.value;
    if (!widget || widget.image.media?.kind !== "video") {
        return;
    }
    try {
        const frame = videoViews.get(widget.id)?.captureFrame();
        if (!frame) {
            return;
        }
        const image = await window.images!.edit(widget.image.path, frame.png);
        image.name = `${widget.image.name.replace(/\.[^.]+$/, "")}-frame-${frame.time.toFixed(3)}s.png`;
        const id = add(image);
        const captured = windows.value.find(item => item.id === id);
        if (captured) {
            captured.displayName = image.name;
        }
    } catch (cause) {
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : String(cause)
        );
    }
}

/**
 * Store runtime media metadata alongside the host-provided file details.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param value - Untrusted or current value to validate or transform.
 */
function setVideoMetadata(
    widget: ImageWindow,
    value: { width: number; height: number; duration: number | null }
) {
    widget.image.width = value.width;
    widget.image.height = value.height;
    widget.image.metadata = {
        ...widget.image.metadata,
        "Duration (seconds)": value.duration,
        "Video width (pixels)": value.width,
        "Video height (pixels)": value.height
    };
}

/** Save the native source or export its selected display scaling without workspace overlays. */
/** Export full-resolution source quantities in the current scaling/band, optionally masked by the active polygon. */
/** Stop the host operation independently of other queued document actions. */
async function cancelNumericalExport() {
    if (!exportingNumerical.value || cancellingNumerical.value) {
        return;
    }
    cancellingNumerical.value = true;
    try {
        await window.images!.cancelNumericalExport();
    } catch (cause) {
        cancellingNumerical.value = false;
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : String(cause)
        );
    }
}

async function exportNumerical(selected: boolean) {
    const widget = activeWidget.value;
    if (
        !widget ||
        widget.loading ||
        widget.graph ||
        !widget.image.supportsNumericalExport ||
        exportingNumerical.value ||
        (selected && !widget.region)
    ) {
        return;
    }
    numericalExportPercent.value = 0;
    exportingNumerical.value = true;
    cancellingNumerical.value = false;
    const image = widget.image;
    try {
        const destination = await window.images!.exportNumerical(
            image.path,
            {
                pluginId: image.pluginId,
                scaling: image.scaling,
                rasterBand: image.rasterBand,
                ...(selected &&
                    widget.region && {
                        polygon: widget.region.map(point => ({ ...point }))
                    })
            },
            percent => {
                numericalExportPercent.value = percent;
            }
        );
        if (destination) {
            emit("numericalExported", destination);
        }
    } catch (cause) {
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : String(cause)
        );
    } finally {
        exportingNumerical.value = false;
        cancellingNumerical.value = false;
    }
}

async function saveImage() {
    const widget = activeWidget.value;

    if (
        !widget ||
        widget.graph ||
        widget.loading ||
        widget.error ||
        !widget.image.path ||
        savingImage.value ||
        !window.images
    ) {
        return;
    }

    savingImage.value = true;

    try {
        const source = widget.image;
        let svgRaster;

        if (source.rasterizePreviewOnSave && source.previewDataUrl) {
            if (widget.colorScale) {
                svgRaster = await colorizePreview(
                    source.previewDataUrl,
                    widget.colorScale
                );
            } else {
                svgRaster = await rasterizeSvg(source.previewDataUrl);
            }
        } else {
            svgRaster = undefined;
        }

        await window.images.save(source.path, {
            pluginId: source.pluginId,
            ...(source.rasterBand !== undefined && {
                rasterBand: source.rasterBand
            }),
            ...(source.supportsSourceColorScale && { sourceValues: true }),
            ...(widget.colorScale && {
                colorScale: validateColorScale(widget.colorScale)
            }),
            ...(source.scaling && { scaling: source.scaling }),
            ...(svgRaster && { svgRaster })
        });
    } catch (cause) {
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : "Unable to save image."
        );
    } finally {
        savingImage.value = false;
    }
}

/**
 * Toggle the active image metadata panel; graph windows do not expose
 * image metadata.
 */
function toggleMetadata() {
    if (activeWidget.value && !activeWidget.value.graph) {
        activeWidget.value.metadataOpen = !activeWidget.value.metadataOpen;
    }
}

/**
 * Resolve the selected coordinate source and update graphs associated with
 * this image. Existing slices retain their original source channel.
 *
 * @param widget - Workspace window whose state is being read or updated.
 */
function refreshMetadataAxes(widget: ImageWindow) {
    widget.image = applyAxisSelection(
        resolveMetadataAxes(
            resetAxisSelection(widget.image),
            widget.metadataAxesSource
        ),
        widget.image.axisSelection
    );

    for (const item of windows.value) {
        if (item.graph?.series) {
            for (const series of item.graph.series) {
                if (
                    series.sourceId === widget.id &&
                    series.source.path === widget.image.path &&
                    series.source.rasterBand === widget.image.rasterBand
                ) {
                    series.source = widget.image;
                }
            }
            item.graph.source = item.graph.series[0]!.source;
            item.graph.data = combineSlices(
                item.graph.series.map(series => ({
                    name: `${series.source.name} · ${slicePosition(series.source, series.selection.orientation, series.selection.index)}`,
                    data: sliceAxes(
                        series.rawData,
                        series.source,
                        series.selection.orientation
                    )
                }))
            );
            continue;
        }
        if (
            item.graph?.sourceId === widget.id &&
            item.graph.source.path === widget.image.path &&
            item.graph.source.rasterBand === widget.image.rasterBand
        ) {
            item.graph.source = widget.image;

            if (item.graph.rawData) {
                item.graph.data = sliceAxes(
                    item.graph.rawData,
                    widget.image,
                    item.graph.selection.orientation
                );
            }

            const { orientation, index } = item.graph.selection;

            item.image.name = `${orientation === "horizontal" ? "Horizontal" : "Vertical"} slice: ${widget.image.name} · ${slicePosition(widget.image, orientation, index)}`;
        }
    }
}

/**
 * Apply an embedded or attached coordinate source and enable its axis
 * display.
 */
/**
 * Apply a reader coordinate choice and refresh existing graphs from their
 * original indices.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param choice - Choice used by select axis coordinate.
 */
function selectAxisCoordinate(
    widget: ImageWindow,
    choice: { dimension: "row" | "column"; id: string }
) {
    widget.image = chooseAxis(widget.image, choice.dimension, choice.id);
    refreshMetadataAxes(widget);
}

function selectMetadataAxes(widget: ImageWindow, source: string) {
    if (
        source !== "embedded" &&
        !metadataAxesCandidates(widget.image).some(
            item => item.path === source && item.axes
        )
    ) {
        return;
    }

    widget.metadataAxesSource = source;
    widget.image = resetAxisSelection(widget.image);
    refreshMetadataAxes(widget);
    widget.axesEnabled = true;
}

/**
 * Reopen one widget's source selection and refresh or clear its region without
 * changing other windows.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param band - One-based source band or measurement selection.
 */
async function selectRasterBand(widget: ImageWindow, band: number) {
    if (widget.loading || band === widget.image.rasterBand) {
        return;
    }
    widget.loading = true;
    try {
        const previous = widget.image;
        const image = await window.images!.selectBand(
            previous.path,
            previous.pluginId,
            band
        );
        if (!windows.value.includes(widget)) {
            return;
        }
        if (previous.attachedMetadata) {
            image.attachedMetadata = previous.attachedMetadata;
        }
        widget.image = applyAxisSelection(image, previous.axisSelection);
        if (
            previous.width !== image.width ||
            previous.height !== image.height
        ) {
            delete widget.region;
            delete widget.activePolygonId;
            delete widget.polygons;
            delete widget.regionResult;
            widget.regionVersion = (widget.regionVersion ?? 0) + 1;
            widget.regionBusy = false;
            delete widget.regionError;
        }
        delete widget.colorScale;
        delete widget.colorPreviewDataUrl;
        refreshMetadataAxes(widget);
        if (widget.region) {
            void refreshRegion(widget);
        }
    } catch (cause) {
        emit(
            "metadataError",
            cause instanceof Error
                ? cause.message
                : "Unable to select the source band or measurement."
        );
    } finally {
        widget.loading = false;
    }
}

/**
 * Attach selected JSON files to the active image and resolve any
 * applicable axis definitions.
 */
async function attachMetadata() {
    const widget = activeWidget.value;

    if (!widget || widget.graph || widget.loading || attachingMetadata) {
        return;
    }

    attachingMetadata = true;

    try {
        const incoming = await window.images!.attachMetadata(
            widget.image.path,
            {
                name: widget.image.name,
                width: widget.image.width,
                height: widget.image.height,
                metadata: { ...widget.image.metadata }
            }
        );

        if (incoming) {
            const merged = [
                ...new Map(
                    [...(widget.image.attachedMetadata ?? []), ...incoming].map(
                        item => [item.path, item]
                    )
                ).values()
            ] as MetadataAttachment[];

            if (merged.length > MAX_METADATA_FILES_PER_IMAGE) {
                throw new Error(
                    `Attach at most ${MAX_METADATA_FILES_PER_IMAGE} metadata files per image.`
                );
            }

            widget.image.attachedMetadata = merged;
            refreshMetadataAxes(widget);
            widget.metadataOpen = true;
        }
    } catch (cause) {
        emit(
            "metadataError",
            cause instanceof Error
                ? cause.message
                : "Unable to attach metadata."
        );
    } finally {
        attachingMetadata = false;
    }
}

/**
 * Toggle the active image statistics panel when whole-image or region
 * statistics are available.
 */
function toggleStatistics() {
    if (activeWidget.value && hasStatistics.value) {
        activeWidget.value.statisticsOpen = !activeWidget.value.statisticsOpen;
    }
}

/**
 * Toggle the interactive slice selectors on the active image.
 */
function toggleSlice() {
    measurementTool.value = undefined;
    if (
        canSlice.value &&
        activeWidget.value &&
        !(
            isStandardImage(activeWidget.value.image) ||
            activeWidget.value.image.media?.kind === "video"
        )
    ) {
        const widget = activeWidget.value;
        const enabled = !widget.sliceEnabled;
        updateSlice(widget, undefined);
        for (const target of windows.value) {
            if (
                target === widget ||
                (widget.linked && target.linked && supportsLinkedSlice(target))
            ) {
                target.sliceEnabled = enabled;
            }
        }
    }
}

/**
 * Select a transient measurement tool for the active scientific image.
 *
 * @param tool - Tool used by measure.
 */
function measure(tool: MeasurementTool | undefined) {
    const widget = activeWidget.value;
    if (
        !widget ||
        widget.loading ||
        widget.graph ||
        widget.error ||
        isStandardImage(widget.image) ||
        widget.image.media?.kind === "video"
    ) {
        return;
    }
    widget.cropping = false;
    linkedPolygons.setMode(widget, false);
    widget.sliceEnabled = false;
    widget.pixelValuesEnabled = false;
    measurementTool.value = tool;
}

/**
 * Toggle rectangular crop selection and leave polygon drawing mode.
 */
function toggleCrop() {
    measurementTool.value = undefined;
    const widget = activeWidget.value;

    if (canSlice.value && widget?.image.supportsCrop) {
        widget.cropping = !widget.cropping;
        linkedPolygons.setMode(widget, false);
    }
}

/**
 * Toggle polygon drawing and leave rectangular crop mode.
 */
function togglePolygon() {
    measurementTool.value = undefined;
    const widget = activeWidget.value;

    if (canSlice.value && widget) {
        linkedPolygons.setMode(widget, !widget.polygonDrawing);
    }
}

/**
 * Store a closed source-pixel polygon and begin computing statistics
 * inside it.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param polygon - Source-pixel edge vertices defining the selected region.
 */
function selectRegion(widget: ImageWindow, polygon: PolygonPoint[]) {
    try {
        linkedPolygons.commit(widget, polygon);
    } catch (cause) {
        emit(
            "scalingError",
            cause instanceof Error ? cause.message : String(cause)
        );
        return;
    }
}

/**
 * Invalidate pending region reads and restore the whole-image statistics
 * view.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param propagate - Propagate used by clear region.
 */
async function clearRegion(widget = activeWidget.value, propagate = true) {
    if (!widget || widget.graph) {
        return;
    }

    if (propagate) {
        linkedPolygons.setMode(widget, false);
        for (const peer of linkedPolygons.members(widget)) {
            if (peer !== widget) {
                void clearRegion(peer, false);
            }
        }
    }
    linkedPolygons.preview(widget, undefined);
    widget.polygonDrawing = false;
    widget.regionVersion = (widget.regionVersion ?? 0) + 1;
    delete widget.region;
    delete widget.activePolygonId;
    delete widget.regionResult;
    delete widget.regionError;
    widget.regionBusy = false;

    if (
        !widget.image.statistics &&
        !widget.previewWholeStatistics &&
        !widget.wholeStatisticsBusy &&
        widget.image.previewDataUrl
    ) {
        const version = widget.regionVersion;

        widget.regionBusy = true;

        try {
            const result = await previewRegionStatistics(widget.image);

            if (widget.regionVersion === version) {
                widget.previewWholeStatistics = result.statistics;
            }
        } catch (cause) {
            if (widget.regionVersion === version) {
                widget.regionError =
                    cause instanceof Error
                        ? cause.message
                        : "Unable to read preview statistics.";
            }
        } finally {
            if (widget.regionVersion === version) {
                widget.regionBusy = false;
            }
        }
    }
}

/**
 * Toggle physical or pixel-coordinate axes on the active image.
 */
function toggleAxes() {
    if (
        canSlice.value &&
        activeWidget.value &&
        !(
            isStandardImage(activeWidget.value.image) ||
            activeWidget.value.image.media?.kind === "video"
        )
    ) {
        activeWidget.value.axesEnabled = !activeWidget.value.axesEnabled;
    }
}

/**
 * Toggle inspection across linked scientific images, keeping standard
 * eyedroppers independent.
 */
function togglePixelValues() {
    measurementTool.value = undefined;
    if (
        (canSlice.value || activeWidget.value?.image.media?.kind === "video") &&
        activeWidget.value
    ) {
        const widget = activeWidget.value;
        const enabled = !widget.pixelValuesEnabled;
        const scientific = supportsLinkedSlice(widget);
        if (!enabled) {
            updatePixel(widget, undefined);
        }
        for (const target of windows.value) {
            if (
                target === widget ||
                (scientific &&
                    widget.linked &&
                    target.linked &&
                    supportsLinkedSlice(target))
            ) {
                target.pixelValuesEnabled = enabled;
            }
        }
    }
}

/**
 * Undo or redo the active standard image without changing its view or window
 * identity.
 *
 * @param direction - Requested movement, dimension, or history direction.
 */
async function moveEditHistory(direction: "undo" | "redo") {
    const widget = activeWidget.value;
    if (
        !widget ||
        widget.graph ||
        editorSession.value ||
        videoAdjustment.value
    ) {
        return;
    }
    if (widget.image.media?.kind === "video") {
        videoHistory.move(widget, direction);
    } else if (isStandardImage(widget.image)) {
        await editHistory.move(widget, direction);
    }
}

/**
 * Route editing shortcuts to the active image only when no dialog or text
 * input owns them.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function editHistoryKey(event: KeyboardEvent) {
    if (editorSession.value || document.querySelector(".q-dialog")) {
        return;
    }
    const direction = undoShortcut(event);
    if (
        !direction ||
        !activeWidget.value ||
        !(
            isStandardImage(activeWidget.value.image) ||
            activeWidget.value.image.media?.kind === "video"
        )
    ) {
        return;
    }
    event.preventDefault();
    void moveEditHistory(direction);
}

/**
 * Open a preview session for the active standard image without changing the
 * workspace.
 *
 * @param tool - Tool used by edit image.
 */
function editImage(tool: ImageEditorTool) {
    const widget = activeWidget.value;
    if (
        !widget ||
        widget.loading ||
        widget.graph ||
        !isStandardImage(widget.image)
    ) {
        return;
    }
    editorError.value = "";
    editorSession.value = { widget, image: widget.image, tool };
}

/**
 * Persist a dialog result and replace only the original editing target,
 * keeping its identity.
 *
 * @param png - Png used by apply editor.
 */
async function applyEditor(png: string) {
    const session = editorSession.value;
    if (!session || editorSaving.value) {
        return;
    }
    editorSaving.value = true;
    editorError.value = "";
    try {
        const image = await window.images!.edit(session.image.path, png);
        if (
            windows.value.includes(session.widget) &&
            session.widget.image === session.image
        ) {
            replaceEditedImage(session.widget, image, session.image.name);
        }
        editorSession.value = undefined;
    } catch (cause) {
        editorError.value =
            cause instanceof Error ? cause.message : String(cause);
    } finally {
        editorSaving.value = false;
    }
}

/**
 * Clear source-grid selections and display caches before installing edited
 * pixels in place.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @param image - Source image information and its current viewing state.
 * @param name - Display name or stable key used to identify the target.
 * @param record - Callback recording a completed edit or polygon.
 */
function replaceEditedImage(
    widget: ImageWindow,
    image: ImageInfo,
    name: string,
    record = true
) {
    if (record) {
        editHistory.record(widget, image, name);
    }
    delete widget.region;
    delete widget.activePolygonId;
    delete widget.polygons;
    delete widget.regionResult;
    delete widget.previewWholeStatistics;
    delete widget.colorScale;
    delete widget.colorPreviewDataUrl;
    widget.polygonDrawing = false;
    widget.cropping = false;
    widget.displayName = name;
    complete(widget.id, image);
}

/**
 * Replace the current window with a persistent edit while preserving the
 * source file.
 *
 * @param operation - Operation callback or identifier to execute.
 */
async function transformImage(operation: ImageTransform) {
    const widget = activeWidget.value;
    if (widget?.image.media?.kind === "video") {
        const value = {
            ...(widget.videoAppearance ?? defaultVideoAppearance())
        };
        if (operation.startsWith("rotate")) {
            value.rotation = ((value.rotation +
                (operation === "rotate-right" ? 90 : 270)) %
                360) as VideoAppearance["rotation"];
        } else {
            const horizontal = operation === "flip-horizontal";
            const key =
                horizontal === (value.rotation % 180 === 0) ? "flipX" : "flipY";
            value[key] = !value[key];
        }
        videoHistory.change(widget, value);
        return;
    }

    if (
        !widget ||
        widget.graph ||
        widget.loading ||
        !isStandardImage(widget.image)
    ) {
        return;
    }
    const source = widget.image;
    widget.loading = true;
    delete widget.error;
    try {
        const decoded = new Image();
        decoded.src = source.previewDataUrl!;
        await decoded.decode();
        const image = await window.images!.transform(
            source.path,
            operation,
            source.width ?? decoded.naturalWidth,
            source.height ?? decoded.naturalHeight
        );
        if (!windows.value.includes(widget)) {
            return;
        }
        replaceEditedImage(widget, image, source.name);
    } catch (cause) {
        if (windows.value.includes(widget)) {
            widget.error =
                cause instanceof Error ? cause.message : String(cause);
        }
    } finally {
        widget.loading = false;
    }
}

/**
 * Apply ribbon zoom to the active image, broadcasting only when it is linked.
 *
 * @param action - Requested application or window action.
 */
function zoomImage(action: "in" | "out" | "fit") {
    const widget = activeWidget.value;
    if (!widget || !(canSlice.value || widget.image.media?.kind === "video")) {
        return;
    }
    const view = widget.navigation ?? DEFAULT_IMAGE_VIEW;

    let zoom;

    if (action === "fit") {
        zoom = 1 as const;
    } else {
        zoom = Math.max(
            MIN_IMAGE_ZOOM,
            Math.min(
                MAX_IMAGE_ZOOM,
                view.zoom *
                    (action === "in" ? ZOOM_STEP_FACTOR : 1 / ZOOM_STEP_FACTOR)
            )
        );
    }
    updateView(
        widget,
        zoom === 1 ? { ...DEFAULT_IMAGE_VIEW } : { ...view, zoom }
    );
}

/**
 * Bring a window to the front.
 *
 * @param widget - Workspace window whose state is being read or updated.
 */
function activate(widget: ImageWindow) {
    if (activeId.value !== widget.id) {
        widget.z = ++zIndex;
        activeId.value = widget.id;
    }
}

/**
 * Restore an existing product window instead of opening a duplicate.
 *
 * @param path - Local path or metadata lookup path to resolve.
 * @returns Restored an existing product window instead of opening a duplicate.
 */
function focusImage(path: string): boolean {
    const existing = windows.value.find(
        widget => !widget.graph && widget.image.path === path
    );
    if (!existing) {
        return false;
    }
    restore(existing);
    return true;
}

/**
 * Create and activate an image widget; return its session-local window
 * identifier.
 *
 * @param image - Source image information and its current viewing state.
 * @param loading - Whether the source is still being loaded.
 * @returns And activate an image widget; return its session-local window
 * identifier.
 */
function add(image: ImageInfo, loading = false) {
    delete loadingPercent.value[image.path];
    const position =
        (windows.value.length % INITIAL_CASCADE_POSITIONS) * CASCADE_OFFSET_PX +
        INITIAL_WINDOW_INSET_PX;
    const widget: ImageWindow = {
        id: ++sequence,
        image: resolveMetadataAxes(image),
        loading,
        rect: fitWindow(
            { x: position, y: position, ...widgetWindowSize.value },
            bounds
        ),
        minimized: false,
        maximized: false,
        z: ++zIndex
    };

    windows.value.push(widget);
    void initializePreviewStatistics(
        windows.value.find(item => item.id === widget.id)!
    );
    activeId.value = widget.id;

    return widget.id;
}

/**
 * Populate a loading widget and refresh its statistics, axes, and product
 * state.
 *
 * @param id - Session-local widget identifier returned by add.
 * @param image - Completed reader output; ignored if the widget was closed
 * while loading.
 */
function complete(id: number, image: ImageInfo) {
    const widget = windows.value.find(item => item.id === id);

    if (!widget) {
        return;
    }

    widget.image = applyAxisSelection(
        resolveMetadataAxes(image, widget.metadataAxesSource),
        widget.image.axisSelection
    );

    if (widget.displayName) {
        widget.image.name = widget.displayName;
    }

    widget.loading = false;
    void initializePreviewStatistics(widget);

    if (widget.region) {
        void refreshRegion(widget);
    }
}

/**
 * End loading and retain an error message on the existing widget.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @param message - Plain-text status, failure, or protocol message.
 */
function fail(id: number, message: string) {
    const widget = windows.value.find(item => item.id === id);

    if (!widget) {
        return;
    }

    widget.loading = false;
    widget.error = message;
    widget.image.pluginName = "Failed to load";
}

/**
 * Serialize persistent image and diagnostic windows for the workspace.
 *
 * @returns Detached geometry, source paths, and analysis selections.
 * Transient graphs and unfinished loading placeholders are excluded.
 */
function snapshot(): SavedImageWindow[] {
    return windows.value
        .filter(widget => widget.image.pluginId && !widget.graph)
        .map(widget => ({
            id: widget.id,
            ...(widget.image.sourceConfiguration && {
                sourceConfiguration: JSON.parse(
                    JSON.stringify(widget.image.sourceConfiguration)
                )
            }),
            ...(widget.image.axisSelection && {
                axisSelection: { ...widget.image.axisSelection }
            }),
            ...(widget.placement && { placement: { ...widget.placement } }),
            ...(widget.restoreRect && {
                restoreRect: { ...widget.restoreRect }
            }),
            ...(widget.displayName && { displayName: widget.displayName }),
            ...(widget.videoAppearance && {
                videoAppearance: { ...widget.videoAppearance }
            }),
            ...(widget.linked && { linked: true }),
            ...(widget.navigation && { navigation: { ...widget.navigation } }),
            ...(widget.image.rasterBand !== undefined && {
                rasterBand: widget.image.rasterBand
            }),
            ...(widget.region && {
                region: widget.region.map(point => ({ ...point }))
            }),
            ...(widget.polygons?.length && {
                polygons: widget.polygons.map(polygon => ({
                    ...polygon,
                    points: polygon.points.map(point => ({ ...point }))
                }))
            }),
            ...(widget.activePolygonId && {
                activePolygonId: widget.activePolygonId
            }),
            ...(widget.metadataAxesSource !== undefined && {
                metadataAxesSource: widget.metadataAxesSource
            }),
            ...(widget.image.scaling && { scaling: widget.image.scaling }),
            ...(widget.image.attachedMetadata?.length && {
                metadataFiles: widget.image.attachedMetadata.map(
                    item => item.path
                )
            }),
            ...(widget.colorScale && {
                colorScale: {
                    ...widget.colorScale,
                    colors: [...widget.colorScale.colors]
                }
            }),
            path: widget.image.path,
            pluginId: widget.image.pluginId,
            rect: { ...widget.rect },
            minimized: widget.minimized,
            maximized: widget.maximized,
            z: widget.z
        }));
}

/**
 * Restore saved widget geometry and selections, then initialize statistics
 * and image analysis.
 *
 * @param saved - Persisted state to restore after validation.
 */
function hydrate(saved: RestoredImageWindow[]) {
    loadingPercent.value = {};
    windowLayout.clear();
    editHistory.clear();
    videoHistory.clear();
    windows.value = saved.map(widget => {
        return {
            id: widget.id,
            ...(widget.placement && { placement: { ...widget.placement } }),
            ...(widget.restoreRect && {
                restoreRect: { ...widget.restoreRect }
            }),
            ...(widget.displayName && { displayName: widget.displayName }),
            ...(widget.videoAppearance && {
                videoAppearance: { ...widget.videoAppearance }
            }),
            ...(widget.linked && { linked: true }),
            ...(widget.navigation && { navigation: { ...widget.navigation } }),
            ...(widget.colorScale && { colorScale: widget.colorScale }),
            image: applyAxisSelection(
                resolveMetadataAxes(
                    widget.displayName
                        ? { ...widget.image, name: widget.displayName }
                        : widget.image,
                    widget.metadataAxesSource
                ),
                widget.axisSelection
            ),
            ...(widget.metadataAxesSource !== undefined && {
                metadataAxesSource: widget.metadataAxesSource
            }),
            ...(widget.region && {
                region: widget.region.map(point => ({ ...point })),
                statisticsOpen: true
            }),
            ...(widget.polygons?.length && {
                polygons: widget.polygons.map(polygon => ({
                    ...polygon,
                    points: polygon.points.map(point => ({ ...point }))
                }))
            }),
            ...(widget.activePolygonId && {
                activePolygonId: widget.activePolygonId
            }),
            loading: widget.loading ?? false,
            rect: widget.placement
                ? regionRect(widget.placement, bounds)
                : fitWindow(widget.rect, bounds),
            minimized: widget.minimized,
            maximized: widget.maximized,
            z: widget.z,
            ...(widget.error && { error: widget.error })
        };
    });
    sequence = Math.max(0, ...saved.map(widget => widget.id));
    zIndex = Math.max(0, ...saved.map(widget => widget.z));
    activeId.value = windows.value.find(widget => widget.z === zIndex)?.id;

    for (const widget of windows.value) {
        void initializePreviewStatistics(widget);

        if (widget.region && !widget.loading) {
            void refreshRegion(widget);
        }
    }
}

/**
 * Toggle a widget between its saved rectangle and the workspace canvas
 * bounds.
 *
 * @param widget - Workspace window whose state is being read or updated.
 */
function toggleMaximize(widget: ImageWindow) {
    widget.maximized = !widget.maximized;
    activate(widget);
}

/**
 * Unminimize a widget and bring it to the front.
 *
 * @param widget - Workspace window whose state is being read or updated.
 */
function restore(widget: ImageWindow) {
    widget.minimized = false;
    activate(widget);
}

/**
 * Remove a widget and reactivate the most recently used visible window.
 *
 * @param widget - Workspace window whose state is being read or updated.
 */
function close(widget: ImageWindow) {
    windows.value = windows.value.filter(item => item.id !== widget.id);

    if (activeId.value === widget.id) {
        const previous = windows.value
            .filter(item => !item.minimized)
            .reduce<ImageWindow | undefined>(
                (latest, item) =>
                    !latest || item.z > latest.z ? item : latest,
                undefined
            );

        activeId.value = undefined;

        if (previous) {
            activate(previous);
        }
    }
}

onMounted(() => {
    stopLoadProgress = window.images?.onLoadProgress?.((filePath, percent) => {
        loadingPercent.value[filePath] = percent;
    });
});

onBeforeUnmount(() => stopLoadProgress?.());
onMounted(() => window.addEventListener("keydown", editHistoryKey));
onBeforeUnmount(() => window.removeEventListener("keydown", editHistoryKey));

defineExpose({
    focusImage,
    measure,
    add,
    complete,
    fail,
    hydrate,
    snapshot,
    toggleMetadata,
    zoomImage,
    transformImage,
    editImage,
    moveEditHistory,
    attachMetadata,
    toggleStatistics,
    toggleSlice,
    togglePixelValues,
    toggleAxes,
    toggleCrop,
    togglePolygon,
    managePolygons,
    showHistograms,
    clearRegion,
    setScaling,
    saveImage,
    exportNumerical,
    cancelNumericalExport,
    adjustVideo,
    captureVideoFrame,
    arrangeWindows,
    compareImages,
    openColorScale
} satisfies ImageWorkspaceAPI);
</script>

<style scoped>
.snap-preview {
    position: absolute;
    z-index: 2147483647;
    pointer-events: none;
    border: 2px solid var(--q-primary);
    background: color-mix(in srgb, var(--q-primary) 16%, transparent);
    border-radius: 6px;
}

.image-workspace {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
}

.numerical-export-progress {
    position: absolute;
    top: 12px;
    right: 16px;
    z-index: 100000;
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: calc(100% - 32px);
    padding: 8px 12px;
    border: 1px solid var(--nova-border);
    border-radius: 6px;
    background: var(--nova-surface);
    color: var(--nova-text);
    box-shadow: 0 3px 12px #0003;
}

.workspace-stage {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
}

.image-canvas {
    min-width: 0;
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    isolation: isolate;
    background: var(--nova-hover);
}

.canvas-empty {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    color: var(--nova-muted);
    pointer-events: none;
}

.image-area {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
}

.widget-content {
    min-width: 0;
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: auto;
    background: #111b27;
    color: #c8d3df;
}

.widget-content img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.widget-content p {
    padding: 16px;
}

.window-tray {
    display: flex;
    gap: 4px;
    align-items: center;
    height: 36px;
    flex-shrink: 0;
    overflow-x: auto;
    background: var(--nova-tray);
    padding: 0 8px;
}

.window-tray :deep(.q-btn) {
    max-width: 200px;
    flex-shrink: 0;
}

.window-tray :deep(.q-btn__content) {
    flex-wrap: nowrap;
    overflow: hidden;
    white-space: nowrap;
}
</style>
