// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { ref } from "vue";
import type { ImageWindow } from "../../../src/types/image-window";
import type { ImageAPI } from "../../../src/types/image";
import { useImageStatistics } from "../../../src/composables/useImageStatistics";

const preview = vi.hoisted(() => vi.fn());
vi.mock("../../../src/utils/region-statistics", () => ({
    previewRegionStatistics: preview
}));

function setup() {
    const windows = ref<ImageWindow[]>([
        {
            id: 1,
            image: {
                name: "sample",
                path: "/sample",
                pluginId: "custom-preview-reader",
                supportsPreviewStatistics: true,
                pluginName: "Raster",
                previewDataUrl: "original"
            },
            rect: { x: 0, y: 0, width: 520, height: 360 },
            minimized: false,
            maximized: false,
            z: 1
        }
    ]);
    return {
        windows,
        widget: windows.value[0]!,
        stats: useImageStatistics(windows)
    };
}

afterEach(() => {
    preview.mockReset();
    delete window.images;
});

test("preview statistics report failures, discard closed results, and prioritize scientific labels", async () => {
    const { windows, widget, stats } = setup();
    preview.mockRejectedValueOnce("decode failed");
    await stats.initializePreviewStatistics(widget);
    expect(widget.previewStatisticsError).toBe(
        "Unable to calculate raster statistics."
    );
    expect(widget.wholeStatisticsBusy).toBe(false);
    preview.mockRejectedValueOnce(new Error("canvas unavailable"));
    await stats.initializePreviewStatistics(widget);
    expect(widget.previewStatisticsError).toBe("canvas unavailable");
    let finish!: (value: unknown) => void;
    preview.mockImplementationOnce(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const pending = stats.initializePreviewStatistics(widget);
    windows.value = [];
    finish({ statistics: { Mean: 1 }, sampled: true });
    await pending;
    expect(widget.previewWholeStatistics).toBeUndefined();
    widget.previewWholeStatistics = { Mean: 2 };
    widget.previewWholeSampled = true;
    expect(stats.statisticsLabel(widget)).toContain("sampled");
    widget.image.metadata = { "Statistics quantity": "Intensity" };
    expect(stats.statisticsLabel(widget)).toBe("Intensity");
    widget.image.metadata.Scaling = "Power";
    expect(stats.statisticsLabel(widget)).toBe("Power");
    expect(stats.displayStatistics(widget)).toEqual({ Mean: 2 });
});

test("region failures and superseded requests do not overwrite current results", async () => {
    const { widget, stats } = setup();
    await stats.refreshRegion(widget);
    expect(preview).not.toHaveBeenCalled();
    widget.region = [
        { row: 0, column: 0 },
        { row: 1, column: 0 },
        { row: 1, column: 1 }
    ];
    preview.mockRejectedValueOnce("failed");
    await stats.refreshRegion(widget);
    expect(widget.regionError).toBe("Unable to calculate region statistics.");
    expect(stats.displayStatistics(widget)).toEqual({});
    let reject!: (cause: unknown) => void;
    preview.mockImplementationOnce(
        () =>
            new Promise((_resolve, fail) => {
                reject = fail;
            })
    );
    const first = stats.refreshRegion(widget);
    const result = {
        statistics: { Mean: 8 },
        wholeImageStatistics: { Mean: 4 },
        sampled: true,
        sampleCount: 1,
        valueLabel: "Luminance"
    };
    preview.mockResolvedValueOnce(result);
    await stats.refreshRegion(widget);
    reject(new Error("stale request"));
    await first;
    expect(widget.regionError).toBeUndefined();
    expect(widget.regionResult).toEqual(result);
    expect(stats.displayStatistics(widget)).toEqual({ Mean: 8 });
    expect(widget.regionBusy).toBe(false);
    const region = vi.fn().mockRejectedValue(new Error("reader unavailable"));
    window.images = { region } as unknown as ImageAPI;
    widget.image.supportsSourceRegions = true;
    await stats.refreshRegion(widget);
    expect(widget.regionError).toBe("reader unavailable");
});
