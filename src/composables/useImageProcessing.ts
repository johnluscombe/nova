import { validateColorScale } from "@/types/color-scale";
import type { Ref, ComputedRef } from "vue";
import type { ImageInfo } from "@/types/image";
import type { ImageWindow } from "@/types/image-window";
import type { FormationProduct } from "@/types/formation";
import type { ImageCrop } from "@/types/crop";
import type { SliceSelection } from "@/types/slice";
import type { Scaling } from "@/types/scaling";
import { formationSettings, siddSettings } from "@/composables/useSettings";
import { sliceAxes, slicePosition } from "@/utils/slice-axes";
import {
    supportsLinkedSlice,
    sliceFraction,
    relativeSlice,
    combineSlices
} from "@/utils/linked-slices";
import { previewSlice } from "@/utils/image-slice";

/**
 * Workspace state and lifecycle callbacks required to create derived products
 * and update analysis windows.
 */
interface ProcessingContext {
    windows: Ref<ImageWindow[]>;

    activeWidget: ComputedRef<ImageWindow | undefined>;

    add: (image: ImageInfo, loading?: boolean) => number;

    complete: (id: number, image: ImageInfo) => void;

    fail: (id: number, message: string) => void;

    refreshMetadataAxes: (widget: ImageWindow) => void;

    refreshRegion: (widget: ImageWindow) => Promise<void>;

    diagnosticProduct: (widget: ImageWindow) => FormationProduct | undefined;

    onError: (message: string) => void;
}

/**
 * Coordinate asynchronous image products and graphs through the workspace's
 * window lifecycle.
 */
export function useImageProcessing(context: ProcessingContext) {
    const {
        windows,
        activeWidget,
        add,
        complete,
        fail,
        refreshMetadataAxes,
        refreshRegion,
        diagnosticProduct,
        onError
    } = context;

    /**
     * Create a source-pixel crop in a loading widget while retaining the
     * original image window.
     */
    async function cropImage(widget: ImageWindow, selection: ImageCrop) {
        widget.cropping = false;

        const source = widget.image;
        const id = add(
            {
                name: `${source.name} — cropping`,
                path: "",
                pluginId: "",
                pluginName: source.pluginName
            },
            true
        );

        try {
            complete(
                id,
                await window.images!.crop(
                    source.path,
                    source.pluginId,
                    {
                        ...selection
                    },
                    ...(source.rasterBand !== undefined
                        ? [source.rasterBand]
                        : [])
                )
            );
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : String(cause);

            fail(id, message);
            onError(message);
        }
    }

    /**
     * Open an independent line graph and populate it from source samples or
     * preview luminance.
     */
    async function createSliceGraph(
        source: ImageInfo,
        selection: SliceSelection
    ) {
        const { orientation, index } = selection;
        const original = windows.value.find(widget => widget.image === source);
        const peers = original?.linked
            ? windows.value.filter(
                  widget =>
                      widget !== original &&
                      widget.linked &&
                      supportsLinkedSlice(widget)
              )
            : [];
        const fraction = sliceFraction(source, selection);
        const sources = [
            { source, sourceId: original?.id, selection },
            ...peers.map(widget => ({
                source: widget.image,
                sourceId: widget.id,
                selection: relativeSlice(widget.image, orientation, fraction)
            }))
        ];
        const title = peers.length
            ? `Linked ${orientation} slice: ${sources.map(item => item.source.name).join(" + ")}`
            : `${orientation === "horizontal" ? "Horizontal" : "Vertical"} slice: ${source.name} · ${slicePosition(source, orientation, index)}`;
        const commonOptions = peers.length
            ? source.scalingOptions?.filter(scaling =>
                  sources.every(
                      item =>
                          item.source.supportsSourceSlices &&
                          item.source.scalingOptions?.includes(scaling)
                  )
              )
            : source.scalingOptions;
        const sameScaling = sources.every(
            item => item.source.scaling === source.scaling
        );
        const id = add(
            {
                name: title,
                path: source.path,
                pluginId: "",
                pluginName: "Slice graph",
                ...(commonOptions?.length
                    ? {
                          scalingOptions: commonOptions,
                          ...(sameScaling ? { scaling: source.scaling } : {})
                      }
                    : {})
            },
            true
        );
        windows.value.find(widget => widget.id === id)!.graph = {
            source,
            sourceId: original?.id,
            selection: { ...selection }
        };
        try {
            const results = await Promise.all(
                sources.map(async item => {
                    try {
                        return {
                            ...item,
                            rawData: await readSlice(
                                item.source,
                                item.selection
                            )
                        };
                    } catch (cause) {
                        if (!peers.length) {
                            throw cause;
                        }
                        throw new Error(
                            `${item.source.name}: ${cause instanceof Error ? cause.message : String(cause)}`
                        );
                    }
                })
            );
            const widget = windows.value.find(widget => widget.id === id);
            if (widget?.graph) {
                widget.graph.rawData = results[0]!.rawData;
                if (peers.length) {
                    widget.graph.series = results.map(item => ({
                        ...item,
                        sourceId: item.sourceId!
                    }));
                    widget.graph.data = combinedGraph(widget.graph.series);
                } else {
                    widget.graph.data = sliceAxes(
                        results[0]!.rawData,
                        source,
                        orientation
                    );
                }
                widget.loading = false;
            }
        } catch (cause) {
            fail(
                id,
                cause instanceof Error
                    ? cause.message
                    : "Unable to read image slice."
            );
        }
    }

    /** Read the same selected samples from a native source reader or its labelled preview fallback. */
    async function readSlice(
        source: ImageInfo,
        selection: SliceSelection,
        scaling = source.scaling
    ) {
        return source.supportsSourceSlices
            ? window.images!.slice(
                  source.path,
                  source.pluginId,
                  selection.orientation,
                  selection.index,
                  scaling,
                  ...(source.rasterBand !== undefined
                      ? [source.rasterBand]
                      : [])
              )
            : previewSlice(source, selection.orientation, selection.index);
    }

    /** Build labelled, axis-aware traces from captured linked source samples. */
    function combinedGraph(
        series: NonNullable<NonNullable<ImageWindow["graph"]>["series"]>
    ) {
        return combineSlices(
            series.map(item => ({
                name: `${item.source.name} · ${slicePosition(item.source, item.selection.orientation, item.selection.index)}`,
                data: sliceAxes(
                    item.rawData,
                    item.source,
                    item.selection.orientation
                )
            }))
        );
    }

    /**
     * Open a loading widget and form a persistent SICD from the active CPHD
     * using saved settings.
     */
    async function formSicd() {
        const widget = activeWidget.value;

        if (
            !widget ||
            widget.loading ||
            widget.graph ||
            !widget.image.supportsFormSicd
        ) {
            return;
        }

        const source = widget.image;
        const id = add(
            {
                name: `${source.name} — forming SICD`,
                path: "",
                pluginId: "",
                pluginName: "SICD"
            },
            true
        );

        try {
            const result = await window.images!.formSicd(
                source.path,
                source.pluginId,
                { ...formationSettings.value }
            );

            complete(id, result);
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : String(cause);

            fail(id, message);
            onError(message);
        }
    }

    /**
     * Open a loading widget and derive a persistent SIDD from the active
     * source SICD.
     */
    async function createSidd() {
        const widget = activeWidget.value;

        if (
            !widget ||
            widget.loading ||
            widget.graph ||
            diagnosticProduct(widget) ||
            !widget.image.supportsCreateSidd
        ) {
            return;
        }

        const source = widget.image;
        const id = add(
            {
                name: `${source.name} — creating SIDD`,
                path: "",
                pluginId: "",
                pluginName: "SIDD"
            },
            true
        );

        try {
            const result = await window.images!.createSidd(
                source.path,
                source.pluginId,
                { ...siddSettings.value }
            );

            complete(id, result);
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : String(cause);

            fail(id, message);
            onError(message);
        }
    }

    /**
     * Refresh the active image or graph for a supported scaling mode,
     * preserving failures for display.
     */
    async function setScaling(scaling: Scaling) {
        const widget = activeWidget.value;

        if (
            !widget ||
            widget.loading ||
            !widget.image.scalingOptions?.includes(scaling) ||
            widget.image.scaling === scaling
        ) {
            return;
        }

        widget.loading = true;

        try {
            if (widget.graph) {
                if (widget.graph.series) {
                    const updated = await Promise.all(
                        widget.graph.series.map(async item => ({
                            ...item,
                            rawData: await readSlice(
                                item.source,
                                item.selection,
                                scaling
                            )
                        }))
                    );
                    if (!windows.value.includes(widget)) {
                        return;
                    }
                    widget.graph.series = updated;
                    widget.graph.rawData = updated[0]!.rawData;
                    widget.graph.data = combinedGraph(updated);
                } else {
                    const { source, selection } = widget.graph;
                    const data = await window.images!.slice(
                        source.path,
                        source.pluginId,
                        selection.orientation,
                        selection.index,
                        scaling,
                        ...(source.rasterBand !== undefined
                            ? [source.rasterBand]
                            : [])
                    );

                    widget.graph.rawData = data;
                    widget.graph.data = sliceAxes(
                        data,
                        widget.graph.source,
                        selection.orientation
                    );
                }
                widget.image.scaling = scaling;
            } else {
                const image = await window.images!.rescale(
                    widget.image.path,
                    widget.image.pluginId,
                    scaling,
                    ...(widget.colorScale ||
                    widget.image.rasterBand !== undefined
                        ? [
                              widget.colorScale
                                  ? validateColorScale(widget.colorScale)
                                  : undefined
                          ]
                        : []),
                    ...(widget.image.rasterBand !== undefined
                        ? [widget.image.rasterBand]
                        : [])
                );

                if (widget.image.attachedMetadata) {
                    image.attachedMetadata = widget.image.attachedMetadata;
                }

                widget.image = image;
                refreshMetadataAxes(widget);

                if (widget.region) {
                    void refreshRegion(widget);
                }
            }

            delete widget.error;
        } catch (cause) {
            onError(
                cause instanceof Error
                    ? cause.message
                    : "Unable to change scaling."
            );
        } finally {
            widget.loading = false;
        }
    }

    return { cropImage, createSliceGraph, formSicd, createSidd, setScaling };
}
