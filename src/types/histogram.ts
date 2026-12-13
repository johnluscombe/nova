import type { HistogramBins } from "@nova/plugin-sdk";

/** Explicit quantity and sampling provenance for a histogram of one image or selected region. */
export interface HistogramData extends HistogramBins {
    valueLabel: string;

    sampleCount: number;

    sampled: boolean;

    origin: "source" | "preview";
}

/**
 * Validate bounded plugin histogram output and ensure counts account for every
 * finite sample.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param sampleCount - Sample count used by validate histogram.
 * @returns Validated bounded plugin histogram output and ensure counts account
 * for every finite sample.
 */
export function validateHistogram(
    value: unknown,
    sampleCount: number
): HistogramBins {
    const histogram = value as HistogramBins | null;

    if (
        !histogram ||
        !Array.isArray(histogram.counts) ||
        !Array.isArray(histogram.edges) ||
        histogram.counts.length > 256 ||
        (histogram.counts.length === 0
            ? histogram.edges.length !== 0 || sampleCount !== 0
            : histogram.edges.length !== histogram.counts.length + 1) ||
        !histogram.counts.every(
            count => Number.isSafeInteger(count) && count >= 0
        ) ||
        !histogram.edges.every(
            (edge, index, edges) =>
                Number.isFinite(edge) &&
                (index === 0 || edge > edges[index - 1]!)
        ) ||
        histogram.counts.reduce((sum, count) => sum + count, 0) !== sampleCount
    ) {
        throw new Error("Plugin returned invalid histogram data.");
    }
    return { counts: [...histogram.counts], edges: [...histogram.edges] };
}
