import type { ImageAxis } from "./axes";

/** Horizontal selects one source row; vertical selects one source column. */
export type SliceOrientation = "horizontal" | "vertical";

/**
 * Ordered scalar samples for a line graph. Readers return pixel indices; the
 * renderer may convert positions to physical coordinates.
 */
export interface SliceData {
    /** Optional per-line mapping that takes precedence over the image-wide axis. */
    positionAxis?: ImageAxis;

    /** Named traces for linked-image graphs; omitted for ordinary single-source slices. */
    series?: SliceSeries[];

    /** Explain relative-coordinate conversion or differing value quantities. */
    comparisonNote?: string;

    /** Ordered positions and values; null values create gaps in the graph. */
    points: {
        position: number;

        value: number | null;
    }[];

    /** Horizontal-axis quantity and units after any coordinate conversion. */
    positionLabel: string;

    /** Vertical-axis quantity and units for the selected sample scaling. */
    valueLabel: string;
}

/** A source-grid row or column selected for line analysis. */
export interface SliceSelection {
    orientation: SliceOrientation;

    /** Zero-based row for horizontal slices, or column for vertical slices. */
    index: number;
}

/** A transient linked slice location, matched by relative pixel-center position. */
export interface LinkedSlicePreview {
    orientation: SliceOrientation;

    fraction: number;

    sourceId: number;
}

/** One labelled trace in a combined slice graph. */
export interface SliceSeries {
    name: string;

    data: SliceData;
}
