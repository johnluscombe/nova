import { flushPromises } from "@vue/test-utils";
// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { computed, effectScope, nextTick, ref, type EffectScope } from "vue";
import type { SliceData } from "@nova/plugin-sdk";
import { useColorScale } from "../../../src/composables/useColorScale";
import { useImageProcessing } from "../../../src/composables/useImageProcessing";
import type { ImageInfo, ImageAPI } from "../../../src/types/image";
import type { ImageWindow } from "../../../src/types/image-window";

const preview = vi.hoisted(() => ({ color: vi.fn(), slice: vi.fn() }));
vi.mock("../../../src/utils/color-scale", () => ({
    colorizePreview: preview.color
}));
vi.mock("../../../src/utils/image-slice", () => ({
    previewSlice: preview.slice
}));
const scopes: EffectScope[] = [];
const scale = { minimum: 0, maximum: 100, colors: ["#000000", "#ffffff"] };
const data: SliceData = {
    points: [{ position: 0, value: 2 }],
    positionLabel: "Column",
    valueLabel: "Amplitude"
};
const base: ImageInfo = {
    name: "source.sicd",
    path: "/source.sicd",
    pluginId: "nova.nga-imagery-reader",
    pluginName: "Scientific Imagery",
    previewDataUrl: "original",
    scaling: "amplitude",
    scalingOptions: ["amplitude", "real"],
    metadata: { Format: "SICD / NITF" }
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
}

function setup() {
    const windows = ref<ImageWindow[]>([
        {
            id: 1,
            image: { ...base },
            rect: { x: 0, y: 0, width: 520, height: 360 },
            z: 1,
            maximized: false,
            minimized: false
        }
    ]);
    const activeId = ref(1);
    const active = computed(() =>
        windows.value.find(widget => widget.id === activeId.value)
    );
    const add = vi.fn((image: ImageInfo, loading = false) => {
        const id = Math.max(0, ...windows.value.map(widget => widget.id)) + 1;
        windows.value.push({
            id,
            image,
            loading,
            rect: { x: 0, y: 0, width: 520, height: 360 },
            z: id,
            maximized: false,
            minimized: false
        });
        return id;
    });
    const api = {
        crop: vi.fn(async () => ({ ...base, name: "crop.sicd" })),
        slice: vi.fn(async () => data),
        rescale: vi.fn(async () => ({ ...base, scaling: "real" as const })),
        colorScale: vi.fn(async (): Promise<ImageInfo> => ({
            ...base,
            previewDataUrl: "colored",
            metadata: { Format: "SICD / NITF", Preview: "custom" }
        }))
    };
    window.images = api as unknown as ImageAPI;
    preview.color.mockReset().mockResolvedValue("local-color");
    preview.slice.mockReset().mockResolvedValue(data);
    const complete = vi.fn(),
        fail = vi.fn(),
        onError = vi.fn();
    const refreshMetadataAxes = vi.fn(),
        refreshRegion = vi.fn(async () => {});
    const context = {
        windows,
        activeWidget: active,
        add,
        complete,
        fail,
        onError,
        refreshMetadataAxes,
        refreshRegion
    };
    const processing = {
        ...useImageProcessing(context)
    };
    const scope = effectScope();
    scopes.push(scope);
    const color = scope.run(() => useColorScale(windows, active, onError))!;
    return {
        windows,
        activeId,
        widget: windows.value[0]!,
        api,
        processing,
        color,
        add,
        complete,
        fail,
        onError,
        refreshMetadataAxes,
        refreshRegion
    };
}

afterEach(() => {
    for (const scope of scopes.splice(0)) {
        scope.stop();
    }
    delete window.images;
});

test("preview color errors are visible while canceled or busy editors cannot apply changes", async () => {
    const s = setup();
    s.color.openColorScale();
    s.color.cancelColorScale();
    await s.color.applyColorScale(scale);
    expect(s.widget.colorScale).toBeUndefined();
    s.color.openColorScale();
    s.widget.loading = true;
    await s.color.applyColorScale(scale);
    expect(s.widget.colorScale).toBeUndefined();
    s.widget.loading = false;
    preview.color.mockRejectedValueOnce("canvas unavailable");
    await s.color.applyColorScale(scale);
    await flushPromises();
    expect(s.onError).toHaveBeenLastCalledWith("Unable to color the image.");
    preview.color.mockRejectedValueOnce(new Error("decode failed"));
    s.widget.colorScale = { ...scale, maximum: 90 };
    await flushPromises();
    expect(s.onError).toHaveBeenLastCalledWith("decode failed");
});

test("slice graphs use preview fallback and ignore results after the graph closes", async () => {
    const s = setup();
    await s.processing.createSliceGraph(s.widget.image, {
        orientation: "vertical",
        index: 0
    });
    expect(preview.slice).toHaveBeenCalled();
    expect(s.windows.value[1]!.graph!.data).toEqual(data);
    const pending = deferred<SliceData>();
    (s.widget.image as ImageInfo).supportsSourceSlices = true;
    s.api.slice.mockReturnValueOnce(pending.promise);
    const request = s.processing.createSliceGraph(s.widget.image, {
        orientation: "horizontal",
        index: 0
    });
    s.windows.value.pop();
    pending.resolve(data);
    await request;
    expect(s.windows.value).toHaveLength(2);
    s.api.slice.mockRejectedValueOnce("worker failure");
    await s.processing.createSliceGraph(s.widget.image, {
        orientation: "horizontal",
        index: 0
    });
    expect(s.fail).toHaveBeenLastCalledWith(3, "Unable to read image slice.");
});

test("rescaling preserves sidecars, refreshes polygons, and retains usable data on failure", async () => {
    const s = setup();
    s.widget.colorScale = scale;
    s.widget.region = [
        { row: 0, column: 0 },
        { row: 1, column: 0 },
        { row: 1, column: 1 }
    ];
    s.widget.image.attachedMetadata = [
        { path: "/axes.json", name: "axes.json" }
    ];
    s.widget.error = "old error";
    await s.processing.setScaling("real");
    expect(s.api.rescale).toHaveBeenCalledWith(
        base.path,
        base.pluginId,
        "real",
        scale
    );
    expect(s.widget.image.attachedMetadata?.[0]!.path).toBe("/axes.json");
    expect(s.refreshMetadataAxes).toHaveBeenCalledWith(s.widget);
    expect(s.refreshRegion).toHaveBeenCalledWith(s.widget);
    expect(s.widget.error).toBeUndefined();
    s.api.rescale.mockRejectedValueOnce("offline");
    await s.processing.setScaling("amplitude");
    expect(s.widget.image.scaling).toBe("real");
    expect(s.onError).toHaveBeenLastCalledWith("Unable to change scaling.");
    expect(s.widget.loading).toBe(false);
});

test("rescaling graph windows updates source samples and graph scaling", async () => {
    const s = setup();
    s.widget.graph = {
        source: base,
        selection: { orientation: "vertical", index: 0 }
    };
    await s.processing.setScaling("real");
    expect(s.widget.graph.rawData).toEqual(data);
    expect(s.widget.graph.data).toEqual(data);
    expect(s.widget.image.scaling).toBe("real");
    expect(s.api.rescale).not.toHaveBeenCalled();
});

test("color controls reject invalid preview ranges and recover after reader failures", async () => {
    const s = setup();
    s.color.openColorScale();
    await s.color.applyColorScale({ ...scale, minimum: 300, maximum: null });
    expect(s.onError).toHaveBeenLastCalledWith(
        expect.stringContaining("below")
    );
    expect(s.widget.colorScale).toBeUndefined();
    (s.widget.image as ImageInfo).supportsSourceColorScale = true;
    s.color.openColorScale();
    s.api.colorScale.mockResolvedValueOnce({ ...base, previewDataUrl: "" });
    await s.color.applyColorScale(scale);
    expect(s.onError).toHaveBeenLastCalledWith(
        "The reader returned no color preview."
    );
    s.color.openColorScale();
    s.api.colorScale.mockRejectedValueOnce("offline");
    await s.color.applyColorScale(scale);
    expect(s.onError).toHaveBeenLastCalledWith("Unable to change color scale.");
    s.color.openColorScale();
    await s.color.applyColorScale(scale);
    expect(s.widget.image.previewDataUrl).toBe("colored");
    expect(s.widget.image.metadata?.Preview).toBe("custom");
    expect(s.widget.colorScale).toEqual(scale);
    s.color.openColorScale();
    await s.color.applyColorScale(undefined);
    expect(s.widget.colorScale).toBeUndefined();
});

test("local color previews discard superseded work and closed-window failures", async () => {
    const s = setup();
    const first = deferred<string>(),
        second = deferred<string>();
    preview.color
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
    s.widget.colorScale = scale;
    await nextTick();
    s.widget.colorScale = { ...scale, maximum: 200 };
    await nextTick();
    first.resolve("stale");
    await first.promise;
    expect(s.widget.colorPreviewDataUrl).toBeUndefined();
    second.resolve("current");
    await second.promise;
    await nextTick();
    expect(s.widget.colorPreviewDataUrl).toBe("current");
    const closing = deferred<string>();
    preview.color.mockReturnValueOnce(closing.promise);
    s.widget.colorScale = { ...scale, maximum: 150 };
    await nextTick();
    s.windows.value = [];
    await nextTick();
    closing.reject(new Error("late error"));
    await closing.promise.catch(() => {});
    await nextTick();
    expect(s.onError).not.toHaveBeenCalled();
});

test("color processing ignores a source that closes while its reader is running", async () => {
    const s = setup();
    (s.widget.image as ImageInfo).supportsSourceColorScale = true;
    s.color.openColorScale();
    const pending = deferred<ImageInfo>();
    s.api.colorScale.mockReturnValueOnce(pending.promise);
    const request = s.color.applyColorScale(scale);
    s.windows.value = [];
    pending.resolve(base);
    await request;
    expect(s.widget.colorScale).toBeUndefined();
    expect(s.widget.loading).toBe(false);
    expect(s.onError).not.toHaveBeenCalled();
});

test("linked graph creation maps source grids and rescaling commits all traces together", async () => {
    const s = setup();
    Object.assign(s.widget.image, {
        width: 40,
        height: 20,
        supportsSourceSlices: true
    });
    s.widget.linked = true;
    const peer: ImageWindow = {
        ...s.widget,
        id: 2,
        image: {
            ...s.widget.image,
            path: "/peer.sicd",
            name: "peer.sicd",
            width: 80,
            height: 40
        }
    };
    s.windows.value.push(peer);
    await s.processing.createSliceGraph(s.widget.image, {
        orientation: "horizontal",
        index: 5
    });
    expect(s.api.slice.mock.calls.map(call => call.slice(0, 4))).toEqual([
        ["/source.sicd", "nova.nga-imagery-reader", "horizontal", 5],
        ["/peer.sicd", "nova.nga-imagery-reader", "horizontal", 11]
    ]);
    const graph = s.windows.value.find(widget => widget.graph)!;
    expect(graph.graph?.data?.series).toHaveLength(2);
    s.activeId.value = graph.id;
    const original = graph.graph!.data;
    s.api.slice
        .mockResolvedValueOnce({ ...data, valueLabel: "Real" })
        .mockRejectedValueOnce(new Error("peer reader failed"));
    await s.processing.setScaling("real");
    expect(graph.graph!.data).toBe(original);
    expect(graph.image.scaling).toBe("amplitude");
    expect(s.onError).toHaveBeenCalledWith("peer reader failed");
});

test("crop errors mark the loading product as failed and preserve readable errors", async () => {
    const s = setup();
    for (const cause of [
        new Error("Invalid crop bounds"),
        "Decoder unavailable"
    ]) {
        s.api.crop.mockRejectedValueOnce(cause);
        await s.processing.cropImage(s.widget, {
            left: 0,
            top: 0,
            width: 2,
            height: 2,
            sourceWidth: 4,
            sourceHeight: 4
        });
        const message = cause instanceof Error ? cause.message : cause;
        expect(s.fail).toHaveBeenLastCalledWith(expect.any(Number), message);
        expect(s.onError).toHaveBeenLastCalledWith(message);
    }
    expect(s.complete).not.toHaveBeenCalled();
});

test("linked slice failures identify the failing source and leave a recoverable graph", async () => {
    const s = setup();
    Object.assign(s.widget.image, {
        width: 40,
        height: 20,
        supportsSourceSlices: true
    });
    s.widget.linked = true;
    s.windows.value.push({
        ...s.widget,
        id: 2,
        image: { ...s.widget.image, name: "peer.sicd", path: "/peer.sicd" }
    });
    s.api.slice
        .mockResolvedValueOnce(data)
        .mockRejectedValueOnce("Signal missing");
    await s.processing.createSliceGraph(s.widget.image, {
        orientation: "horizontal",
        index: 3
    });
    expect(s.fail).toHaveBeenCalledWith(
        expect.any(Number),
        expect.stringContaining("peer.sicd: Signal missing")
    );
});

test("rescaling retains attached metadata and refreshes region statistics", async () => {
    const s = setup();
    s.widget.image.attachedMetadata = [
        {
            path: "/metadata.json",
            name: "metadata.json",
            data: { Mission: "Example" }
        }
    ];
    s.widget.region = [
        { row: 0, column: 0 },
        { row: 0, column: 3 },
        { row: 3, column: 3 }
    ];
    await s.processing.setScaling("real");
    expect(s.widget.image.attachedMetadata?.[0]).toMatchObject({
        path: "/metadata.json"
    });
    expect(s.refreshRegion).toHaveBeenCalledWith(s.widget);
    s.api.rescale.mockRejectedValueOnce("unavailable");
    await s.processing.setScaling("amplitude");
    expect(s.onError).toHaveBeenCalledWith("Unable to change scaling.");
    expect(s.widget.loading).toBe(false);
});
