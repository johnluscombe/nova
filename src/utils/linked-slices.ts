import type {
    SliceData,
    SliceOrientation,
    SliceSeries
} from "@nova/plugin-sdk";
import type { ImageInfo } from "@/types/image";
import { isStandardImage } from "@/types/image-edit";
import type { ImageWindow } from "@/types/image-window";
import type { SliceSelection } from "@/types/slice";

/**
 * Linked slicing applies only to ready numerical/preview analysis images,
 * excluding display media and graphs.
 *
 * @param widget - Workspace window whose state is being read or updated.
 * @returns Whether this window can participate in linked slicing.
 */
export function supportsLinkedSlice(widget: ImageWindow): boolean {
    return (
        !widget.loading &&
        !widget.error &&
        !widget.graph &&
        widget.image.media?.kind !== "video" &&
        !isStandardImage(widget.image) &&
        !!widget.image.previewDataUrl &&
        !!widget.image.width &&
        !!widget.image.height
    );
}

/**
 * Match pixel centers relative to each source grid, without implying
 * geographic registration.
 *
 * @param image - Source image information and its current viewing state.
 * @param selection - Selected source bounds, indices, or coordinate
 * identifiers.
 * @returns Normalized position of the selected source pixel center.
 */
export function sliceFraction(
    image: ImageInfo,
    selection: SliceSelection
): number {
    const length =
        selection.orientation === "horizontal" ? image.height : image.width;
    return (selection.index + 0.5) / (length || 1);
}

/**
 * Resolve a normalized linked selection to a bounded row or column in another
 * source.
 *
 * @param image - Source image information and its current viewing state.
 * @param orientation - Horizontal or vertical source slice orientation.
 * @param fraction - Normalized position between zero and one.
 * @returns A bounded source slice corresponding to the normalized selection.
 */
export function relativeSlice(
    image: Pick<ImageInfo, "width" | "height">,
    orientation: SliceOrientation,
    fraction: number
): SliceSelection {
    const length =
        (orientation === "horizontal" ? image.height : image.width) || 1;
    return {
        orientation,
        index: Math.max(0, Math.min(length - 1, Math.floor(fraction * length)))
    };
}

/**
 * Retain compatible source axes; use explicit relative positions when
 * quantities or units differ.
 *
 * @param series - Series used by combine slices.
 * @returns Labeled graph traces with compatible coordinates or explicit
 * relative positions.
 */
export function combineSlices(series: SliceSeries[]): SliceData {
    const first = series[0]!.data;
    const samePositions = series.every(
        item => item.data.positionLabel === first.positionLabel
    );
    const sameValues = series.every(
        item => item.data.valueLabel === first.valueLabel
    );
    const traces = series.map(item => {
        const start = item.data.points[0]?.position ?? 0;
        const end = item.data.points.at(-1)?.position ?? start;
        return {
            ...item,
            data: {
                ...item.data,
                points: item.data.points.map(point => {
                    return {
                        ...point,
                        position: samePositions
                            ? point.position
                            : Math.max(
                                  0,
                                  Math.min(
                                      100,
                                      ((point.position - start) /
                                          (end - start || 1)) *
                                          100
                                  )
                              )
                    };
                })
            }
        };
    });

    return {
        points: traces[0]!.data.points,
        positionLabel: samePositions
            ? first.positionLabel
            : "Relative position (%)",
        valueLabel: sameValues ? first.valueLabel : "Value (see legend)",
        series: traces,
        comparisonNote:
            "Slice locations follow relative image coordinates." +
            (!samePositions
                ? " Horizontal positions are normalized because source axes differ."
                : "") +
            (!sameValues
                ? " Traces have different value quantities or units; see the legend."
                : "")
    };
}
