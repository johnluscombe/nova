import type { ImageAxis } from "./axes";

/**
 * One scalar sample in the requested scaling, together with a human-readable
 * quantity/unit label.
 */
export interface PixelData {
    /** Finite sample value, or null when the selected quantity is undefined. */
    value: number | null;

    valueLabel: string;

    /** Reader-provided physical coordinates, including mappings that vary by source row. */
    coordinates?: {
        label: string;

        unit: ImageAxis["unit"];

        value: number;

        axisId?: string;

        dimension?: "row" | "column";
    }[];

    /** Display color for ordinary-image eyedroppers (alpha is 0–255). */
    rgba?: [number, number, number, number];

    hex?: string;
}

/**
 * Zero-based integer row and column indices of a source pixel, independent of
 * preview dimensions.
 */
export interface PixelPosition {
    row: number;

    column: number;
}
