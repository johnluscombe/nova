import type { HistogramBins } from "@/types/histogram";

/** Count finite values in 256 bins without mutating samples or estimating values from percentiles. */
export function histogramBins(values: number[]): HistogramBins {
    const finite = values.filter(Number.isFinite);
    if (!finite.length) {
        return { counts: [], edges: [] };
    }
    let low = finite.reduce((min, value) => Math.min(min, value));
    let high = finite.reduce((max, value) => Math.max(max, value));
    if (
        low === high ||
        high - low < Math.max(Math.abs(low), Math.abs(high)) * 1e-12
    ) {
        const padding = Math.max(
            0.5,
            Math.max(Math.abs(low), Math.abs(high)) * 1e-6
        );
        low = Math.max(-Number.MAX_VALUE, low - padding);
        high = Math.min(Number.MAX_VALUE, high + padding);
    }
    const edges = Array.from(
        { length: 257 },
        (_, index) => low * (1 - index / 256) + high * (index / 256)
    );
    const counts = Array<number>(256).fill(0);
    for (const value of finite) {
        // Binary search keeps extreme finite ranges from overflowing a normalization subtraction.
        let left = 0,
            right = 256;
        while (left < right) {
            const middle = Math.floor((left + right) / 2);
            if (value < edges[middle + 1]!) {
                right = middle;
            } else {
                left = middle + 1;
            }
        }
        counts[Math.min(left, 255)]!++;
    }
    return { counts, edges };
}
