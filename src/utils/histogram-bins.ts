import type { HistogramBins } from "@nova/plugin-sdk";

/** Number of native preview histogram bins, independent of the display rebinning. */
const HISTOGRAM_BIN_COUNT = 256;
/** Relative tolerances keep nearly constant and extreme-valued ranges representable. */
const FLAT_RANGE_RELATIVE_TOLERANCE = 1e-12;
const FLAT_RANGE_RELATIVE_PADDING = 1e-6;

/**
 * Count finite values in 256 bins without mutating samples or estimating
 * values from percentiles.
 *
 * @param values - Selected values in their original numerical or setting
 * representation.
 * @returns Counts of finite source values in 256 bins.
 */
export function histogramBins(values: number[]): HistogramBins {
    const finite = values.filter(Number.isFinite);
    if (!finite.length) {
        return { counts: [], edges: [] };
    }
    let low = finite.reduce((min, value) => Math.min(min, value));
    let high = finite.reduce((max, value) => Math.max(max, value));
    if (
        low === high ||
        high - low <
            Math.max(Math.abs(low), Math.abs(high)) *
                FLAT_RANGE_RELATIVE_TOLERANCE
    ) {
        const padding = Math.max(
            0.5,
            Math.max(Math.abs(low), Math.abs(high)) *
                FLAT_RANGE_RELATIVE_PADDING
        );
        low = Math.max(-Number.MAX_VALUE, low - padding);
        high = Math.min(Number.MAX_VALUE, high + padding);
    }
    const edges = Array.from(
        { length: HISTOGRAM_BIN_COUNT + 1 },
        (_, index) =>
            low * (1 - index / HISTOGRAM_BIN_COUNT) +
            high * (index / HISTOGRAM_BIN_COUNT)
    );
    const counts = Array<number>(HISTOGRAM_BIN_COUNT).fill(0);
    for (const value of finite) {
        // Binary search keeps extreme finite ranges from overflowing a normalization subtraction.
        let left = 0,
            right = HISTOGRAM_BIN_COUNT;
        while (left < right) {
            const middle = Math.floor((left + right) / 2);
            if (value < edges[middle + 1]!) {
                right = middle;
            } else {
                left = middle + 1;
            }
        }
        counts[Math.min(left, HISTOGRAM_BIN_COUNT - 1)]!++;
    }
    return { counts, edges };
}
