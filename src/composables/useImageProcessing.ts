import type { ImageCrop, Scaling } from "@nova/plugin-sdk";
import { validateColorScale } from "@/types/color-scale";
import type { ImageInfo } from "@/types/image";
import type { ImageWindow } from "@/types/image-window";
import type { SliceSelection } from "@/types/slice";
import { previewSlice } from "@/utils/image-slice";
import {
    supportsLinkedSlice,
    sliceFraction,
    relativeSlice,
    combineSlices
} from "@/utils/linked-slices";
import { sliceAxes, slicePosition } from "@/utils/slice-axes";
import type { Ref, ComputedRef } from "vue";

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

    onError: (message: string) => void;
}

/**
 * Coordinate asynchronous image products and graphs through the workspace's
 * window lifecycle.
 *
 * @param context - Host services and workspace callbacks required by this
 * operation.
 * @returns Reactive state and actions for image processing.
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
        onError
    } = context;

    /**
     * Create a source-pixel crop in a loading widget while retaining the
     * original image window.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param selection - Selected source bounds, indices, or coordinate
     * identifiers.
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
     *
     * @param source - Original source product, image, or dataset.
     * @param selection - Selected source bounds, indices, or coordinate
     * identifiers.
     */
    async function createSliceGraph(
        source: ImageInfo,
        selection: SliceSelection
    ) {
        const { orientation, index } = selection;
        const original = windows.value.find(widget => widget.image === source);

        let peers: ImageWindow[];

        if (original?.linked) {
            peers = windows.value.filter(
                widget =>
                    widget !== original &&
                    widget.linked &&
                    supportsLinkedSlice(widget)
            );
        } else {
            peers = [];
        }
        const fraction = sliceFraction(source, selection);
        const sources = [
            { source, sourceId: original?.id, selection },
            ...peers.map(widget => ({
                source: widget.image,
                sourceId: widget.id,
                selection: relativeSlice(widget.image, orientation, fraction)
            }))
        ];

        let title;

        if (peers.length) {
            title = `Linked ${orientation} slice: ${sources.map(item => item.source.name).join(" + ")}`;
        } else {
            title = `${orientation === "horizontal" ? "Horizontal" : "Vertical"} slice: ${source.name} · ${slicePosition(source, orientation, index)}`;
        }

        let commonOptions: Scaling[] | undefined;

        if (peers.length) {
            commonOptions = source.scalingOptions?.filter(scaling =>
                sources.every(
                    item =>
                        item.source.supportsSourceSlices &&
                        item.source.scalingOptions?.includes(scaling)
                )
            );
        } else {
            commonOptions = source.scalingOptions;
        }
        const sameScaling = sources.every(
            item => item.source.scaling === source.scaling
        );
        const id = add(
            {
                name: title,
                path: source.path,
                pluginId: "",
                pluginName: "Slice graph",
                ...(commonOptions?.length && {
                    scalingOptions: commonOptions,
                    ...(sameScaling ? { scaling: source.scaling } : {})
                })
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

    /**
     * Read the same selected samples from a native source reader or its
     * labelled preview fallback.
     *
     * @param source - Original source product, image, or dataset.
     * @param selection - Selected source bounds, indices, or coordinate
     * identifiers.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @returns The same selected samples from a native source reader or its
     * labelled preview fallback.
     */
    async function readSlice(
        source: ImageInfo,
        selection: SliceSelection,
        scaling = source.scaling
    ) {
        if (source.supportsSourceSlices) {
            return window.images!.slice(
                source.path,
                source.pluginId,
                selection.orientation,
                selection.index,
                scaling,
                ...(source.rasterBand !== undefined ? [source.rasterBand] : [])
            );
        }
        return previewSlice(source, selection.orientation, selection.index);
    }

    /**
     * Build labelled, axis-aware traces from captured linked source samples.
     *
     * @param series - Series used by combined graph.
     * @returns Labelled, axis-aware traces from captured linked source
     * samples.
     */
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
     * Refresh the active image or graph for a supported scaling mode,
     * preserving failures for display.
     *
     * @param scaling - Numerical representation requested for the source
     * samples.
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

    return { cropImage, createSliceGraph, setScaling };
}
