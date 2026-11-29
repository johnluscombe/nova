import type { SliceOrientation } from "@nova/plugin-sdk";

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
