import type { PolygonPoint, RegionStatistics } from "@nova/plugin-sdk";
import { REC709_LUMINANCE_WEIGHTS } from "../constants/image-data";
import { PREVIEW_MAX_SIDE_PX } from "../constants/image-data";
import type { ImageInfo } from "../types/image";
import { polygonIntervals, validatePolygon } from "../types/region";
import { histogramBins } from "./histogram-bins";

/**
 * Compute percentiles 0 through 100 with linear interpolation over finite
 * values.
 *
 * @param values - Numerical samples; nonfinite values are excluded without
 * mutating the input.
 * @returns Ordinal percentile labels mapped to values, or null for empty
 * finite input.
 */
export function percentileStatistics(
    values: number[]
): Record<string, number | null> {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);

    return Object.fromEntries(
        Array.from({ length: 101 }, (_, p) => {
            let suffix;

            if (p >= 11 && p <= 13) {
                suffix = "th" as const;
            } else {
                suffix =
                    ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[
                        p % 10
                    ] ?? "th";
            }
            const position = (p * (sorted.length - 1)) / 100,
                low = Math.floor(position),
                high = Math.ceil(position);

            let value;

            if (sorted.length) {
                value =
                    sorted[low]! +
                    (sorted[high]! - sorted[low]!) * (position - low);
            } else {
                value = null;
            }

            return [`${p}${suffix} percentile`, value];
        })
    );
}

/**
 * Compute preview luminance statistics on a canvas capped at 1600 pixels per
 * side.
 *
 * @param polygon - Optional polygon in source-pixel edge coordinates, not
 * preview coordinates.
 * @returns Selected and whole-image percentiles, excluding fully transparent
 * pixels. Values describe displayed luminance, not original scientific
 * samples.
 *
 * @param image - Source image information and its current viewing state.
 * @param includeHistogram - Include histogram used by preview region
 * statistics.
 */
export async function previewRegionStatistics(
    image: ImageInfo,
    polygon?: PolygonPoint[],
    includeHistogram = false
): Promise<RegionStatistics> {
    if (!image.previewDataUrl) {
        throw new Error("This image has no preview to sample.");
    }

    const decoded = new Image();

    decoded.src = image.previewDataUrl;
    await decoded.decode();

    const width = image.width ?? decoded.naturalWidth,
        height = image.height ?? decoded.naturalHeight;

    let points;

    if (polygon) {
        points = validatePolygon(polygon, width, height);
    } else {
        points = undefined;
    }
    const scale = Math.min(
        1,
        PREVIEW_MAX_SIDE_PX /
            Math.max(decoded.naturalWidth, decoded.naturalHeight)
    );
    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(decoded.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(decoded.naturalHeight * scale));

    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error("Region sampling is unavailable.");
    }

    context.drawImage(decoded, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const whole: number[] = [],
        selected: number[] = [];

    for (let y = 0; y < canvas.height; y++) {
        let intervals;

        if (points) {
            intervals = polygonIntervals(
                ((y + 0.5) * height) / canvas.height,
                points
            );
        } else {
            intervals = [[0, width]];
        }
        let intervalIndex = 0;

        for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;

            if (!pixels[i + 3]) {
                continue;
            }

            const value =
                REC709_LUMINANCE_WEIGHTS[0] * pixels[i]! +
                REC709_LUMINANCE_WEIGHTS[1] * pixels[i + 1]! +
                REC709_LUMINANCE_WEIGHTS[2] * pixels[i + 2]!;

            whole.push(value);

            const column = ((x + 0.5) * width) / canvas.width;

            while (
                intervalIndex < intervals.length &&
                column > intervals[intervalIndex]![1]! + 1e-8
            ) {
                intervalIndex++;
            }

            if (
                intervalIndex < intervals.length &&
                column >= intervals[intervalIndex]![0]! - 1e-8
            ) {
                if (points) {
                    selected.push(value);
                }
            }
        }
    }

    const statistics = percentileStatistics(points ? selected : whole);

    return {
        statistics,
        ...(includeHistogram && {
            histogram: histogramBins(points ? selected : whole)
        }),
        wholeImageStatistics: points ? percentileStatistics(whole) : statistics,
        valueLabel: "Preview luminance (0–255)",
        sampleCount: points ? selected.length : whole.length,
        sampled: canvas.width !== width || canvas.height !== height
    };
}
