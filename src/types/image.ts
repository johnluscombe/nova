import type { PluginActionValues, PluginActionPreview } from "@nova/plugin-sdk";
import type {
    PluginProcessingChain,
    ImagePluginManifest,
    ImagePluginResult,
    NumericalExportOptions,
    ColorScale,
    ImageCrop,
    PolygonPoint,
    RegionStatistics,
    MetadataImageContext,
    MetadataAttachment,
    ImageAxes,
    AxisSelection,
    PixelData,
    Scaling,
    SliceData,
    SliceOrientation,
    PluginActionProgress,
    RibbonActionImage,
    RibbonActionResult
} from "@nova/plugin-sdk";
import type { ImageSaveOptions } from "./image-export";
import type { ImageImportUpdate, ImageImportResult } from "./image-import";
import type { HostedActionDialog } from "./plugin-ui";

/**
 * Opened image identity and decoder output, enriched by the host with metadata
 * attachments, axis selection, and source-operation capabilities.
 */
export interface ImageInfo extends ImagePluginResult {
    /** Persisted generic processing history associated with this product. */
    processingChain?: PluginProcessingChain;

    /** Coordinate source before applying per-window display choices; never persisted. */
    axisBase?: ImageAxes;

    /** Active per-window coordinate choices. */
    axisSelection?: AxisSelection;

    /** Host-issued streaming URL, recreated when a workspace reloads the source file. */
    mediaUrl?: string;

    /** Host-validated family processing label from the owning manifest. */
    imageTab?: string;

    /**
     * Original decoder axes retained when a sidecar overrides the displayed
     * axes.
     */
    embeddedAxes?: ImageAxes;

    /**
     * Resolved coordinate source: "embedded", "pixel", or an attached metadata
     * path.
     */
    axesSource?: string;

    /** Explanation shown when resolving attached coordinate metadata. */
    axesNotice?: string;

    attachedMetadata?: MetadataAttachment[];

    name: string;

    /** Native source path used for subsequent reader operations. */
    path: string;

    pluginId: string;

    pluginName: string;

    /** Whether the decoder can persist a crop of source data. */
    supportsCrop?: boolean;

    /**
     * Whether line graphs can use original samples rather than preview pixels.
     */
    supportsSourceSlices?: boolean;

    /** Whether inspection can read exact original samples. */
    supportsSourcePixels?: boolean;

    /** Whether polygon statistics can be computed from original samples. */
    supportsSourceRegions?: boolean;
}

/**
 * Result of plugin discovery, including usable manifests and errors
 * encountered while loading plugins.
 */
export interface ImagePluginStatus {
    directory: string;

    plugins: ImagePluginManifest[];

    errors: string[];
}

/**
 * Renderer-facing image operations exposed by the Electron preload bridge.
 * Source reads and file writes run through the main process.
 */
export interface ImageAPI {
    /**
     * Receive an import configuration request; unsubscribe on component
     * teardown.
     *
     * @param callback - Callback invoked when the requested operation
     * completes or changes.
     * @returns Receive an import configuration request; unsubscribe on
     * component teardown.
     */
    onDataImportRequest(
        callback: (request: import("./data-import").DataImportRequest) => void
    ): () => void;

    /**
     * Inspect a source, or request a bounded preview of proposed settings.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param options - Operation settings, including any optional limits and
     * callbacks.
     * @param preview - Preview data or whether a bounded preview is requested.
     * @returns Inspected a source, or request a bounded preview of proposed
     * settings.
     */
    inspectDataImport(
        id: string,
        options?: unknown,
        preview?: boolean
    ): Promise<unknown>;

    /**
     * Accept settings or cancel without creating an image window.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param config - Selected source interpretation or plugin configuration.
     */
    answerDataImport(
        id: string,
        config: import("./data-import").DataImportConfiguration | null
    ): Promise<void>;

    /**
     * Read embedded source metadata on demand, independently of the display
     * summary.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns Embedded source metadata on demand, independently of the
     * display summary.
     */
    rawMetadata(
        filePath: string,
        pluginId: string,
        band?: number
    ): Promise<{ format: "xml" | "json" | "text"; content: string }>;

    /**
     * Open a one-based source band/measurement without modifying its source
     * file.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns Opened a one-based source band/measurement without modifying
     * its source file.
     */
    selectBand(
        filePath: string,
        pluginId: string,
        band: number
    ): Promise<ImageInfo>;
    /**
     * Render a scientific preview using source-unit clipping limits and an RGB
     * palette.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scale - Source clipping limits and ordered color palette, or
     * geometry scale.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     * @returns Rendered a scientific preview using source-unit clipping limits
     * and an RGB palette.
     */
    colorScale(
        filePath: string,
        pluginId: string,
        scale: ColorScale | undefined,
        scaling?: Scaling,
        band?: number
    ): Promise<ImageInfo>;

    /**
     * Save native bytes or convert to the destination raster encoding using
     * the
     * selected display scaling. Return the destination or null on
     * cancellation.
     * Always request a destination.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param options - Operation settings, including any optional limits and
     * callbacks.
     * @returns Save native bytes or convert to the destination raster encoding
     * using the selected display scaling. Return the destination or null on
     * cancellation. Always request a destination.
     */
    save(filePath: string, options?: ImageSaveOptions): Promise<string | null>;

    /** Cancel the active numerical export and stop its source worker. */
    cancelNumericalExport(): Promise<void>;

    /**
     * Subscribe to measured preview loading progress; return a listener
     * cleanup function.
     *
     * @param callback - Callback invoked when the requested operation
     * completes or changes.
     * @returns Subscribe to measured preview loading progress; return a
     * listener cleanup function.
     */
    onLoadProgress?(
        callback: (filePath: string, percent: number) => void
    ): () => void;

    /**
     * Ask for an NPZ/CSV destination and atomically export current source
     * quantities.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param options - Operation settings, including any optional limits and
     * callbacks.
     * @param onProgress - Callback receiving completed work as an integer
     * percentage.
     * @returns Ask for an NPZ/CSV destination and atomically export current
     * source quantities.
     */
    exportNumerical(
        filePath: string,
        options: NumericalExportOptions,
        onProgress?: (percent: number) => void
    ): Promise<string | null>;

    /**
     * Read the original ordinary image for full-resolution color sampling.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns The original ordinary image for full-resolution color sampling.
     */
    editorSource(filePath: string): Promise<string>;

    /**
     * Persist an edited ordinary image as lossless PNG data.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param png - Png used by edit.
     * @returns Persist an edited ordinary image as lossless PNG data.
     */
    edit(filePath: string, png: string): Promise<ImageInfo>;

    /**
     * Create a persistent rotated or reflected ordinary image.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param operation - Operation callback or identifier to execute.
     * @param width - Width in the coordinate system used by this operation.
     * @param height - Height in the coordinate system used by this operation.
     * @returns A persistent rotated or reflected ordinary image.
     */
    transform(
        filePath: string,
        operation: import("./image-edit").ImageTransform,
        width: number,
        height: number
    ): Promise<ImageInfo>;

    /**
     * Create a persistent source-pixel crop and return its decoded image.
     * @param selection - Integer edges and dimensions in the original source
     * grid.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns A persistent source-pixel crop and return its decoded image.
     */
    crop(
        filePath: string,
        pluginId: string,
        selection: ImageCrop,
        band?: number
    ): Promise<ImageInfo>;

    /**
     * Compute bounded source-polygon statistics for an opened image.
     *
     * @param polygon - Vertices in source-pixel edge coordinates,
     * independent of display size.
     * @param scaling - A source-supported numerical quantity; preview
     * luminance is a renderer fallback.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns Computed bounded source-polygon statistics for an opened image.
     */
    region(
        filePath: string,
        pluginId: string,
        polygon: PolygonPoint[],
        scaling?: Scaling,
        band?: number
    ): Promise<RegionStatistics>;

    /**
     * Import selected paths or show a native picker.
     *
     * @param onUpdate - Receives loading placeholders followed by final
     * image or error states.
     * @param paths - Native image, ZIP, or metadata paths; omit to open the
     * file picker.
     * @returns Collected import failures after final progress states have
     * been reconciled.
     */
    importFiles(
        onUpdate: (update: ImageImportUpdate) => void,
        paths?: string | string[]
    ): Promise<ImageImportResult>;

    /**
     * Choose JSON sidecars for an image; return null when the native
     * picker is canceled.
     *
     * @param imagePath - Image path used by attach metadata.
     * @param context - Host services and workspace callbacks required by this
     * operation.
     * @returns Selected JSON sidecars for an image; return null when the
     * native picker is canceled.
     */
    attachMetadata(
        imagePath: string,
        context?: MetadataImageContext
    ): Promise<MetadataAttachment[] | null>;

    /**
     * Read an exact source pixel in a supported numerical scaling.
     *
     * @param row - Zero-based source row index.
     * @param column - Zero-based source column index.
     * @returns A finite value or null when the selected quantity is
     * undefined.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     */
    pixel(
        filePath: string,
        pluginId: string,
        row: number,
        column: number,
        scaling?: Scaling,
        band?: number
    ): Promise<PixelData>;

    /**
     * Reopen an image preview and statistics using a supported numerical
     * scaling mode.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param colorScale - Source-unit clipping limits and ordered RGB palette.
     * @param band - One-based source band or measurement selection.
     * @returns Reopen an image preview and statistics using a supported
     * numerical scaling mode.
     */
    rescale(
        filePath: string,
        pluginId: string,
        scaling: Scaling,
        colorScale?: ColorScale,
        band?: number
    ): Promise<ImageInfo>;

    /**
     * Resolve a desktop File object to its native path for drag-and-drop
     * imports.
     *
     * @param file - Local file or path used by this operation.
     * @returns Resolved a desktop File object to its native path for
     * drag-and-drop imports.
     */
    pathForFile(file: File): string;

    /**
     * Read source samples along a row or column for an independent line
     * graph.
     *
     * @param index - Zero-based row for horizontal slices, or column for
     * vertical slices.
     * @returns Ordered source pixel positions; physical-axis conversion
     * happens in the renderer.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param orientation - Horizontal or vertical source slice orientation.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     */
    slice(
        filePath: string,
        pluginId: string,
        orientation: SliceOrientation,
        index: number,
        scaling?: Scaling,
        band?: number
    ): Promise<SliceData>;

    /**
     * Open one image, optionally delivering a loading placeholder before
     * its reader finishes.
     *
     * @param onLoading - Callback receiving loading state or progress updates.
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns Opened one image, optionally delivering a loading placeholder
     * before its reader finishes.
     */
    open(
        onLoading?: (image: ImageInfo) => void,
        filePath?: string
    ): Promise<ImageInfo | null>;

    /**
     * Return the installed image plugin manifests and any discovery
     * errors.
     *
     * @returns The installed image plugin manifests and any discovery errors.
     */
    plugins(): Promise<ImagePluginStatus>;

    /**
     * Persist validated plugin preferences and return updated effective
     * parameters.
     *
     * @param values - Selected values in their original numerical or setting
     * representation.
     * @returns Persist validated plugin preferences and return updated
     * effective parameters.
     */
    savePluginSettings(
        values: Record<
            string,
            Record<string, import("@nova/plugin-sdk").PluginSettingValue>
        >
    ): Promise<ImagePluginStatus>;

    /**
     * Choose a file/folder for a plugin-declared path field; null means
     * cancelled.
     *
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param key - Property, dataset, or settings key to resolve.
     * @returns Selected a file/folder for a plugin-declared path field; null
     * means cancelled.
     */
    browsePluginSetting(pluginId: string, key: string): Promise<string | null>;

    /** Open the current profile's plugin directory in the system file manager. */
    openPluginsDirectory(): Promise<void>;

    /**
     * Invoke a declared plugin ribbon action through the main-process
     * host.
     *
     * @returns Invoke a declared plugin ribbon action through the main-process
     * host.
     */
    cancelRibbonAction(): Promise<boolean>;

    /** Calculate plugin-owned coverage or a bounded numerical preview. */
    /**
     * Invoke an allowlisted command owned by the active plugin dialog.
     *
     * @param name - Display name or stable key used to identify the target.
     * @param values - Selected values in their original numerical or setting
     * representation.
     * @param payload - External message payload to validate before use.
     * @returns Invoke an allowlisted command owned by the active plugin
     * dialog.
     */
    commandActionConfiguration(
        name: string,
        values: import("@nova/plugin-sdk").PluginActionValues,
        payload: import("@nova/plugin-sdk").JsonValue
    ): Promise<import("@nova/plugin-sdk").JsonValue>;
    previewActionConfiguration(
        values: PluginActionValues,
        render: boolean
    ): Promise<PluginActionPreview>;

    executeRibbonAction(
        pluginId: string,
        actionId: string,
        activeImage?: RibbonActionImage | null,
        onProgress?: (progress: PluginActionProgress) => void,
        configure?: (
            dialog: HostedActionDialog
        ) => Promise<PluginActionValues | null>
    ): Promise<RibbonActionResult>;
}

declare global {
    /** Electron preload additions to the renderer browser window. */
    interface Window {
        images?: ImageAPI;
    }
}
