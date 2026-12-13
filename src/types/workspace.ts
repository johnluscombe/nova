import type {
    PluginProcessingChain,
    RibbonActionImage,
    AxisSelection,
    ColorScale,
    PolygonPoint,
    Scaling
} from "@nova/plugin-sdk";
import { MAX_SOURCE_BANDS } from "../constants/image-data";
import { MAX_METADATA_FILES_PER_IMAGE } from "../constants/import-limits";
import {
    isWindowRegion,
    type WindowRegion,
    type WindowRect
} from "../utils/window-geometry";
import { isAxisSelection } from "./axes";
import { validateColorScale } from "./color-scale";
import type { ImageInfo } from "./image";
import { isImageLinkView, type ImageLinkView } from "./image-link";
import type { MeasurementTool } from "./measurement";
import {
    validateNamedPolygons,
    validatePolygon,
    type NamedPolygon
} from "./region";
import { isScaling } from "./scaling";
import { isVideoAppearance, type VideoAppearance } from "./video-view";
import type { WindowArrangement, WindowLayoutState } from "./window-layout";

/**
 * Serializable image-widget state stored in the workspace. Transient loading,
 * statistics, and graph data are excluded.
 */
export interface SavedImageWindow {
    /** Persisted source interpretation; sample data remains in the original file. */
    sourceConfiguration?: Record<string, unknown>;

    /** Per-window axis labels/coordinates; never a resampling instruction. */
    axisSelection?: AxisSelection;

    /** Normalized arrangement region and reversible free-window geometry. */
    placement?: WindowRegion;

    restoreRect?: WindowRect;

    /** Saved non-destructive video display edits, separate from encoded media. */
    videoAppearance?: VideoAppearance;

    /** Original display name retained by in-window edits. */
    displayName?: string;

    /** Persist link membership and normalized source view, never the hover cursor. */
    linked?: boolean;

    navigation?: ImageLinkView;

    /** Selected one-based source band/measurement, restored with the image. */
    rasterBand?: number;
    /** Per-image scalar clipping and display palette, preserved with the workspace. */
    colorScale?: ColorScale;

    /** Closed polygon vertices in source pixel-edge coordinates. */
    region?: PolygonPoint[];

    /** Saved region library and currently selected entry; clearing a selection keeps the library. */
    polygons?: NamedPolygon[];

    activePolygonId?: string;

    /**
     * "embedded" or one of metadataFiles, identifying the saved axis
     * preference.
     */
    metadataAxesSource?: string;

    /** Native JSON sidecar paths to reopen with this image. */
    metadataFiles?: string[];

    scaling?: Scaling;

    id: number;

    path: string;

    pluginId: string;

    /** Saved widget geometry in workspace CSS pixels. */
    rect: {
        x: number;

        y: number;

        width: number;

        height: number;
    };

    minimized: boolean;

    maximized: boolean;

    /** Stacking order within the workspace. */
    z: number;
}

/**
 * Saved widget state enriched with decoded image information or a
 * loading/error placeholder during restoration.
 */
export interface RestoredImageWindow extends SavedImageWindow {
    image: ImageInfo;

    error?: string;

    loading?: boolean;
}

/**
 * Validate persisted window identifiers, geometry, source paths, and
 * analysis selections.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated persisted window identifiers, geometry, source paths, and
 * analysis selections.
 */
export function validateWorkspace(value: unknown): SavedImageWindow[] {
    if (!Array.isArray(value) || value.length > 1000) {
        throw new Error("Invalid workspace workspace.");
    }

    const ids = new Set<number>();

    for (const item of value) {
        if (
            !item ||
            (item.sourceConfiguration !== undefined &&
                (!item.sourceConfiguration ||
                    typeof item.sourceConfiguration !== "object" ||
                    Array.isArray(item.sourceConfiguration) ||
                    JSON.stringify(item.sourceConfiguration).length > 65536)) ||
            (item.axisSelection !== undefined &&
                !isAxisSelection(item.axisSelection)) ||
            (item.placement !== undefined && !isWindowRegion(item.placement)) ||
            (item.restoreRect !== undefined &&
                (!item.restoreRect ||
                    ![
                        item.restoreRect.x,
                        item.restoreRect.y,
                        item.restoreRect.width,
                        item.restoreRect.height
                    ].every(Number.isFinite) ||
                    item.restoreRect.x < 0 ||
                    item.restoreRect.y < 0 ||
                    item.restoreRect.width <= 0 ||
                    item.restoreRect.height <= 0)) ||
            (item.videoAppearance !== undefined &&
                !isVideoAppearance(item.videoAppearance)) ||
            (item.displayName !== undefined &&
                (typeof item.displayName !== "string" ||
                    !item.displayName.length ||
                    item.displayName.length > 1024)) ||
            (item.linked !== undefined && typeof item.linked !== "boolean") ||
            (item.navigation !== undefined &&
                !isImageLinkView(item.navigation)) ||
            (item.rasterBand !== undefined &&
                (!Number.isSafeInteger(item.rasterBand) ||
                    item.rasterBand < 1 ||
                    item.rasterBand > MAX_SOURCE_BANDS)) ||
            (item.metadataFiles !== undefined &&
                (!Array.isArray(item.metadataFiles) ||
                    item.metadataFiles.length > MAX_METADATA_FILES_PER_IMAGE ||
                    !item.metadataFiles.every(
                        (file: unknown) =>
                            typeof file === "string" &&
                            file.length > 0 &&
                            file.length < 8192
                    ))) ||
            (item.metadataAxesSource !== undefined &&
                (typeof item.metadataAxesSource !== "string" ||
                    (item.metadataAxesSource !== "embedded" &&
                        !item.metadataFiles?.includes(
                            item.metadataAxesSource
                        )))) ||
            (item.scaling !== undefined && !isScaling(item.scaling)) ||
            !Number.isSafeInteger(item.id) ||
            item.id < 1 ||
            ids.has(item.id) ||
            typeof item.path !== "string" ||
            !item.path ||
            typeof item.pluginId !== "string" ||
            !item.pluginId ||
            typeof item.minimized !== "boolean" ||
            typeof item.maximized !== "boolean" ||
            !Number.isSafeInteger(item.z) ||
            item.z < 0 ||
            !item.rect ||
            ![
                item.rect.x,
                item.rect.y,
                item.rect.width,
                item.rect.height
            ].every(Number.isFinite) ||
            item.rect.x < 0 ||
            item.rect.y < 0 ||
            item.rect.width <= 0 ||
            item.rect.height <= 0
        ) {
            throw new Error("Invalid workspace window state.");
        }

        if (item.region !== undefined) {
            validatePolygon(
                item.region,
                Number.MAX_SAFE_INTEGER,
                Number.MAX_SAFE_INTEGER
            );
        }

        let polygons: NamedPolygon[];

        if (item.polygons !== undefined) {
            polygons = validateNamedPolygons(item.polygons);
        } else {
            polygons = [];
        }
        if (
            item.activePolygonId !== undefined &&
            (typeof item.activePolygonId !== "string" ||
                !polygons.some(
                    polygon => polygon.id === item.activePolygonId
                ) ||
                !item.region)
        ) {
            throw new Error("Invalid active named polygon.");
        }

        if (item.colorScale !== undefined) {
            validateColorScale(item.colorScale);
        }

        ids.add(item.id);
    }

    return value as SavedImageWindow[];
}

/**
 * Public workspace controller exposed to the page for window lifecycle and
 * active-image actions.
 */
export interface ImageWorkspaceAPI {
    /**
     * Focus an existing source window, restoring it if minimized.
     *
     * @param path - Local path or metadata lookup path to resolve.
     * @returns Focus an existing source window, restoring it if minimized.
     */
    focusImage(path: string): boolean;

    /** Edit display clipping limits and palette for the active image. */
    openColorScale(): void;

    /** Save or convert the active source image, always choosing a destination. */
    saveImage(): Promise<void>;

    /**
     * Create and activate an image widget; return its session-local window
     * identifier.
     *
     * @param image - Source image information and its current viewing state.
     * @param loading - Whether the source is still being loaded.
     * @returns And activate an image widget; return its session-local window
     * identifier.
     */
    add(image: ImageInfo, loading?: boolean): number;

    /**
     * Populate an existing loading widget and refresh derived state;
     * ignore windows already closed.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param image - Source image information and its current viewing state.
     */
    complete(id: number, image: ImageInfo): void;

    /**
     * End loading and retain an error message on the existing widget.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param message - Plain-text status, failure, or protocol message.
     */
    fail(id: number, message: string): void;

    /**
     * Serialize persistent image windows, excluding transient graphs and
     * unfinished placeholders.
     *
     * @returns Serialized persistent image windows, excluding transient graphs
     * and unfinished placeholders.
     */
    snapshot(): SavedImageWindow[];

    /**
     * Restore saved widget geometry and selections, then initialize
     * statistics and image navigation.
     *
     * @param saved - Persisted state to restore after validation.
     */
    hydrate(saved: RestoredImageWindow[]): void;

    /**
     * Toggle the active image metadata panel; graph windows do not expose
     * image metadata.
     */
    toggleMetadata(): void;

    /**
     * Attach selected JSON files to the active image and resolve any
     * applicable axis definitions.
     */
    attachMetadata(): Promise<void>;

    /**
     * Toggle the active image statistics panel when whole-image or region
     * statistics are available.
     */
    toggleStatistics(): void;

    /**
     * Toggle the interactive slice selectors on the active image.
     */
    toggleSlice(): void;

    /**
     * Toggle source-pixel inspection for pointer movement over the active
     * image.
     */
    togglePixelValues(): void;

    /**
     * Toggle physical or pixel-coordinate axes on the active image.
     */
    toggleAxes(): void;

    /**
     * Toggle rectangular crop selection and leave polygon drawing mode.
     */
    toggleCrop(): void;

    /**
     * Toggle polygon drawing and leave rectangular crop mode.
     */
    togglePolygon(): void;

    /**
     * Select a transient distance, angle, or area tool for the active
     * scientific image.
     *
     * @param tool - Tool used by measure.
     */
    measure(tool: MeasurementTool | undefined): void;

    /** Manage saved named polygons for the active image. */
    managePolygons(): void;

    /** Show source or explicitly labelled preview histograms for ready scientific images. */
    showHistograms(): void;

    /**
     * Export full-resolution source scalars to an NPZ/CSV file.
     *
     * @param selected - Selected used by export numerical.
     */
    exportNumerical(selected: boolean): Promise<void>;

    /** Cancel an in-progress numerical export without replacing its destination. */
    cancelNumericalExport(): Promise<void>;

    /**
     * Invalidate pending region reads and restore the whole-image
     * statistics view.
     */
    clearRegion(): Promise<void>;

    /**
     * Refresh the active image or graph for a supported scaling mode,
     * preserving failures for display.
     *
     * @param scaling - Numerical representation requested for the source
     * samples.
     */
    setScaling(scaling: Scaling): Promise<void>;

    /**
     * Zoom the active image and any linked peers, or reset their views to fit.
     *
     * @param action - Requested application or window action.
     */
    zoomImage(action: "in" | "out" | "fit"): void;

    /**
     * Arrange workspace windows, snap the active window, or restore earlier
     * geometry.
     *
     * @param action - Requested application or window action.
     */
    arrangeWindows(action: WindowArrangement): void;

    /** Open a visual comparison of two ready still images. */
    compareImages(): void;

    /** Open the active video display adjustment dialog. */
    adjustVideo(): void;

    /** Capture an adjusted, full-resolution frame as an editable PNG window. */
    captureVideoFrame(): Promise<void>;

    /**
     * Undo or redo an applied standard-image edit in the current session.
     *
     * @param direction - Requested movement, dimension, or history direction.
     */
    moveEditHistory(direction: "undo" | "redo"): Promise<void>;

    /**
     * Preview and apply standard image editing tools in the active window.
     *
     * @param tool - Tool used by edit image.
     */
    editImage(tool: import("./image-edit").ImageEditorTool): void;

    /**
     * Rotate or reflect the active ordinary image in its current window.
     *
     * @param operation - Operation callback or identifier to execute.
     */
    transformImage(
        operation: import("./image-edit").ImageTransform
    ): Promise<void>;
}

/**
 * Active-image capabilities used to choose the contextual ribbon tab and
 * enable product creation.
 */
export interface ImageContext {
    /** Processing history of the active ready source, if available. */
    processingChain?: PluginProcessingChain | null;

    /** Ready source in the active image window for generic plugin actions. */
    activeImage?: RibbonActionImage | null;

    /** Native numerical export availability and current operation state. */
    canExportNumerical?: boolean;

    exportingNumerical?: boolean;

    /** At least two still-image previews are ready for visual comparison. */
    canCompare?: boolean;

    /** Home-tab layout commands apply across all media window types. */
    windowLayout?: WindowLayoutState;

    /** A video player is active instead of an image canvas. */
    video?: boolean;

    /** Session-local applied editing history availability. */
    canUndo?: boolean;

    canRedo?: boolean;

    /** Whether the active image can be navigated; zoom is relative to fit. */
    canZoom?: boolean;

    zoom?: number;

    /** Standard display image with editor and eyedropper controls. */
    standard?: boolean;

    /** Whether the active widget has a ready source file that can be saved. */
    canSave?: boolean;

    available: boolean;

    scientific: boolean;

    /** Active decoder's contextual family-processing label. */
    tabLabel?: string;
}
