import type { PolygonPoint } from "./region";
import type { Scaling } from "./scaling";

/** Export original-resolution scalar source quantities, independently from display colors and contrast. */
export interface NumericalExportOptions {
    /** Decoder that opened the source product. */
    pluginId: string;

    /** Compress NPZ archives by default; false writes an uncompressed archive. Ignored for CSV. */
    compressed?: boolean | undefined;

    /** Current scalar quantity, matching Pixel Values rather than display contrast. */
    scaling?: Scaling | undefined;

    /** Current one-based band, polarization, measurement, or layer selection. */
    rasterBand?: number | undefined;

    /** When present, export the polygon bounding box with exterior values set to NaN. */
    polygon?: PolygonPoint[] | undefined;
}
