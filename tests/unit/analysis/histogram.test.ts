// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { validateHistogram } from "../../../src/types/histogram";
import type { ImageInfo, ImageAPI } from "../../../src/types/image";
import { rebinHistogram, readHistogram } from "../../../src/utils/histogram";
import { histogramBins } from "../../../src/utils/histogram-bins";

const image: ImageInfo = {
    name: "source.test",
    path: "/source.test",
    pluginId: "test",
    pluginName: "Test",
    width: 4,
    height: 2,
    scaling: "real",
    rasterBand: 2
};
afterEach(() => {
    delete window.images;
});

test("histogram bins count finite values exactly, preserve endpoints, and handle constant/extreme ranges", () => {
    for (const values of [
        [0, 0, 1, 2, NaN, Infinity],
        [5, 5],
        [-5, -2, 0],
        [Number.MAX_VALUE],
        [-Number.MAX_VALUE, Number.MAX_VALUE],
        [1, 1 + Number.EPSILON]
    ]) {
        const bins = histogramBins(values);
        expect(
            validateHistogram(bins, values.filter(Number.isFinite).length)
        ).toEqual(bins);
        expect(bins.counts.reduce((sum, value) => sum + value, 0)).toBe(
            values.filter(Number.isFinite).length
        );
    }
    expect(histogramBins([NaN])).toEqual({ counts: [], edges: [] });
    const bins = histogramBins([0, 255]);
    expect(bins.counts[0]).toBe(1);
    expect(bins.counts[255]).toBe(1);
    const result = rebinHistogram(
        {
            ...bins,
            valueLabel: "Power",
            sampleCount: 2,
            sampled: false,
            origin: "source"
        },
        16
    );
    expect(result.counts).toHaveLength(16);
    expect(result.edges).toHaveLength(17);
    expect(result.counts.reduce((sum, count) => sum + count, 0)).toBe(2);
});

test("malformed native bins and inconsistent totals are rejected", () => {
    for (const bins of [
        { counts: [2], edges: [0, 0] },
        { counts: [-1], edges: [0, 1] },
        { counts: [1.5], edges: [0, 1] },
        { counts: [2], edges: [0, Infinity] },
        { counts: [], edges: [] }
    ]) {
        expect(() => validateHistogram(bins, 2)).toThrow(/histogram/);
    }
});

test("native histograms preserve quantity, scaling, band and selected polygon", async () => {
    const bins = histogramBins([3, 8]);
    const region = vi.fn(async () => ({
        histogram: bins,
        statistics: { "50th percentile": 5.5 },
        sampleCount: 2,
        sampled: true,
        valueLabel: "Real component"
    }));
    window.images = { region } as unknown as ImageAPI;
    const points = [
        { row: 0, column: 0 },
        { row: 0, column: 2 },
        { row: 2, column: 2 }
    ];
    const result = await readHistogram(
        { ...image, supportsSourceRegions: true },
        points
    );
    expect(result.origin).toBe("source");
    expect(result.valueLabel).toBe("Real component");
    expect(region).toHaveBeenCalledWith(
        image.path,
        image.pluginId,
        points,
        "real",
        2
    );
});

test("older readers use real row samples, excluding nulls and samples outside polygons", async () => {
    const slice = vi.fn(async () => ({
        points: [
            { position: 0, value: 2 },
            { position: 1, value: null },
            { position: 2, value: 9 },
            { position: 3, value: NaN }
        ],
        positionLabel: "Column",
        valueLabel: "Power"
    }));
    window.images = { slice } as unknown as ImageAPI;
    const result = await readHistogram(
        { ...image, supportsSourceSlices: true },
        [
            { row: 0, column: 0 },
            { row: 0, column: 2 },
            { row: 2, column: 2 },
            { row: 2, column: 0 }
        ]
    );
    expect(result.sampleCount).toBe(2);
    expect(result.origin).toBe("source");
    expect(slice).toHaveBeenCalledTimes(2);
    expect(slice).toHaveBeenCalledWith(
        image.path,
        image.pluginId,
        "horizontal",
        0,
        "real",
        2
    );
});

test("whole-image slice fallback samples tall sources evenly and reads small sources completely", async () => {
    const slice = vi.fn(async () => ({
        points: [{ position: 0, value: 3 }],
        positionLabel: "Column",
        valueLabel: "Amplitude"
    }));
    window.images = { slice } as unknown as ImageAPI;
    const small = await readHistogram({
        ...image,
        width: 1,
        height: 2,
        supportsSourceSlices: true
    });
    expect(small.sampleCount).toBe(2);
    expect(small.sampled).toBe(false);
    slice.mockClear();
    const tall = await readHistogram({
        ...image,
        width: 1,
        height: 100,
        supportsSourceSlices: true
    });
    expect(tall.sampleCount).toBe(16);
    expect(tall.sampled).toBe(true);
    expect(slice.mock.calls).toHaveLength(16);
});
