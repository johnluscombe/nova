// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { nextTick } from "vue";
import type { ImageWorkspaceAPI } from "../../../src/types/workspace";
import type { ImageAPI } from "../../../src/types/image";
import ImageWorkspace from "../../../src/components/workspace/ImageWorkspace.vue";

const preview = vi.hoisted(() => vi.fn());
vi.mock("../../../src/utils/region-statistics", () => ({
    previewRegionStatistics: preview
}));

function setup() {
    let resize: (
        entries: { contentRect: { width: number; height: number } }[]
    ) => void;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(
                callback: (
                    entries: {
                        contentRect: { width: number; height: number };
                    }[]
                ) => void
            ) {
                resize = callback;
            }
            observe() {
                resize([{ contentRect: { width: 1000, height: 700 } }]);
            }
            disconnect() {}
        }
    );
    const wrapper = mount(ImageWorkspace, {
        global: {
            stubs: {
                QBtn: {
                    props: ["label"],
                    emits: ["click"],
                    template:
                        "<button @click=\"$emit('click')\">{{ label }}</button>"
                },
                QIcon: true,
                QSpinner: true,
                ImageSliceView: { name: "ImageSliceView", template: "<div />" }
            }
        }
    });
    return { wrapper, api: wrapper.vm as unknown as ImageWorkspaceAPI };
}
const image = {
    name: "sample",
    path: "/sample",
    pluginId: "test",
    pluginName: "Test",
    width: 64,
    height: 64,
    previewDataUrl: "preview"
};
afterEach(() => {
    vi.unstubAllGlobals();
    preview.mockReset();
});

test("clearing polygons can recover whole-image preview statistics and exposes worker failures", async () => {
    const { api, wrapper } = setup();
    try {
        await api.clearRegion();
        api.add(image);
        preview.mockRejectedValueOnce("unavailable");
        await api.clearRegion();
        await nextTick();
        api.toggleStatistics();
        await nextTick();
        expect(
            wrapper.getComponent({ name: "ImageWidget" }).props("widget")
                .regionError
        ).toBe("Unable to read preview statistics.");
        preview.mockResolvedValueOnce({
            statistics: { "50th percentile": 42 },
            sampleCount: 1,
            sampled: false,
            valueLabel: "Intensity"
        });
        await api.clearRegion();
        api.toggleStatistics();
        await nextTick();
        expect(wrapper.text()).toContain("42");
        const second = api.add({ ...image, name: "second" });
        preview.mockRejectedValueOnce(new Error("canvas failure"));
        await api.clearRegion();
        api.toggleStatistics();
        await nextTick();
        expect(
            wrapper
                .findAllComponents({ name: "ImageWidget" })
                .at(-1)!
                .props("widget").regionError
        ).toBe("canvas failure");
        expect(api.snapshot().at(-1)?.id).toBe(second);
    } finally {
        wrapper.unmount();
    }
});

test("metadata attachment limits and worker errors preserve the image's prior sidecars", async () => {
    const { api, wrapper } = setup();
    const attachMetadata = vi.fn();
    vi.stubGlobal("images", { attachMetadata } as unknown as ImageAPI);
    try {
        await api.attachMetadata();
        expect(attachMetadata).not.toHaveBeenCalled();
        api.add(image);
        attachMetadata.mockResolvedValueOnce(
            Array.from({ length: 33 }, (_, i) => ({
                path: `/sidecar-${i}.json`,
                name: `${i}.json`
            }))
        );
        await api.attachMetadata();
        expect(wrapper.emitted("metadataError")?.at(-1)).toEqual([
            "Attach at most 32 metadata files per image."
        ]);
        expect(api.snapshot()[0]!.metadataFiles).toBeUndefined();
        attachMetadata.mockRejectedValueOnce("offline");
        await api.attachMetadata();
        expect(wrapper.emitted("metadataError")?.at(-1)).toEqual([
            "Unable to attach metadata."
        ]);
        attachMetadata.mockResolvedValueOnce([
            { path: "/valid.json", name: "valid.json", data: {} }
        ]);
        await api.attachMetadata();
        expect(api.snapshot()[0]!.metadataFiles).toEqual(["/valid.json"]);
    } finally {
        wrapper.unmount();
    }
});

test("restored polygons recalculate statistics after loading and formation products remain selected", async () => {
    const { api, wrapper } = setup();
    const region = [
        { row: 0, column: 0 },
        { row: 4, column: 0 },
        { row: 4, column: 4 }
    ];
    const source = {
        ...image,
        formationProducts: [
            {
                id: "final",
                title: "Final",
                description: "Final output",
                previewDataUrl: "final"
            },
            {
                id: "input",
                title: "Input",
                description: "Input samples",
                previewDataUrl: "input"
            }
        ]
    };
    const saved = {
        id: 1,
        image: source,
        path: image.path,
        pluginId: image.pluginId,
        region,
        rect: { x: 0, y: 0, width: 520, height: 360 },
        minimized: false,
        maximized: false,
        z: 1,
        formationProductId: "input"
    };
    preview.mockResolvedValue({
        statistics: { Mean: 5 },
        sampled: false,
        sampleCount: 4,
        valueLabel: "Intensity"
    });
    try {
        api.hydrate([saved]);
        await flushPromises();
        expect(preview).toHaveBeenCalled();
        expect(api.snapshot()[0]?.region).toEqual(region);
        expect(api.snapshot()[0]?.region).not.toBe(region);
        expect(api.snapshot()[0]?.formationProductId).toBe("input");
        preview.mockClear();
        api.hydrate([{ ...saved, loading: true }]);
        await flushPromises();
        expect(preview).not.toHaveBeenCalled();
        await api.attachMetadata();
        api.complete(1, source);
        await flushPromises();
        expect(preview).toHaveBeenCalled();
        expect(wrapper.text()).toContain("Input");
    } finally {
        wrapper.unmount();
    }
});

test("widget titlebar gestures maximize and finish pointer operations", async () => {
    const { api, wrapper } = setup();
    try {
        api.add(image);
        await nextTick();
        const title = wrapper.get(".widget-titlebar");
        await title.trigger("pointercancel");
        await title.trigger("dblclick");
        expect(api.snapshot()[0]?.maximized).toBe(true);
        await title.trigger("dblclick");
        expect(api.snapshot()[0]?.maximized).toBe(false);
        const handle = wrapper.get(".resize-handle");
        await handle.trigger("pointerup");
        await handle.trigger("lostpointercapture");
    } finally {
        wrapper.unmount();
    }
});

test("invalid axis selections preserve metadata and invalid color limits surface workspace errors", async () => {
    const { api, wrapper } = setup();
    try {
        api.add(image);
        api.toggleMetadata();
        await nextTick();
        wrapper
            .getComponent({ name: "ImageMetadataPanel" })
            .vm.$emit("selectAxes", "/missing.json");
        await nextTick();
        expect(api.snapshot()[0]?.metadataAxesSource).toBeUndefined();
        api.openColorScale();
        await nextTick();
        wrapper.getComponent({ name: "ColorScaleDialog" }).vm.$emit("apply", {
            minimum: 300,
            maximum: null,
            colors: ["#000000", "#ffffff"]
        });
        await flushPromises();
        expect(wrapper.emitted("scalingError")?.at(-1)?.[0]).toContain("below");
    } finally {
        wrapper.unmount();
    }
});

test("GeoTIFF band changes affect only their widget and failures retain the prior band", async () => {
    const { api, wrapper } = setup();
    const selectBand = vi
        .fn()
        .mockResolvedValue({ ...image, rasterBand: 2, rasterBandCount: 3 });
    vi.stubGlobal("images", { selectBand } as unknown as ImageAPI);
    try {
        api.add({ ...image, rasterBand: 1, rasterBandCount: 3 });
        api.add({ ...image, rasterBand: 1, rasterBandCount: 3 });
        api.toggleMetadata();
        await nextTick();
        const panel = wrapper.getComponent({ name: "ImageMetadataPanel" });
        panel.vm.$emit("selectBand", 2);
        await flushPromises();
        expect(api.snapshot().map(widget => widget.rasterBand)).toEqual([1, 2]);
        panel.vm.$emit("selectBand", 2);
        await flushPromises();
        expect(selectBand).toHaveBeenCalledOnce();
        selectBand.mockRejectedValueOnce(new Error("Band data unavailable"));
        panel.vm.$emit("selectBand", 3);
        await flushPromises();
        expect(wrapper.emitted("metadataError")?.at(-1)).toEqual([
            "Band data unavailable"
        ]);
        expect(api.snapshot().map(widget => widget.rasterBand)).toEqual([1, 2]);
    } finally {
        wrapper.unmount();
    }
});
