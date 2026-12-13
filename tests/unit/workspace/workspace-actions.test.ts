// @vitest-environment jsdom
import { shallowMount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { defineComponent, nextTick } from "vue";
import ImageWorkspace from "../../../src/components/workspace/ImageWorkspace.vue";
import type { ImageInfo } from "../../../src/types/image";
import { defaultVideoAppearance } from "../../../src/types/video-view";
import type { ImageWorkspaceAPI } from "../../../src/types/workspace";
import { formStubs } from "../support/form-stubs";

let wrapper: VueWrapper | undefined;
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "images");
});
const source: ImageInfo = {
    path: "/source.test",
    name: "Source",
    pluginId: "reader",
    pluginName: "Reader",
    width: 64,
    height: 64,
    previewDataUrl: "data:image/png;base64,AA==",
    supportsNumericalExport: true,
    supportsSourceSlices: true
};
const standard: ImageInfo = {
    ...source,
    path: "/source.png",
    pluginId: "nova.raster"
};

/**
 * Keep real workspace state/composables while replacing only leaf rendering.
 *
 * @returns Retained real workspace state/composables while replacing only leaf
 * rendering.
 */
async function setup() {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        }
    );
    vi.stubGlobal(
        "Image",
        class {
            naturalWidth = 64;
            naturalHeight = 64;
            src = "";
            decode() {
                return Promise.resolve();
            }
        }
    );
    const captureFrame = vi
        .fn()
        .mockReturnValue({ png: "data:image/png;base64,cG5n", time: 1.25 });
    const host = {
        onLoadProgress: vi.fn(() => vi.fn()),
        edit: vi.fn().mockResolvedValue({ ...standard, path: "/edited.png" }),
        transform: vi
            .fn()
            .mockResolvedValue({ ...standard, path: "/transformed.png" }),
        slice: vi.fn().mockResolvedValue({
            points: [
                { position: 0, value: 1 },
                { position: 63, value: 2 }
            ],
            positionLabel: "Column",
            valueLabel: "Power"
        }),
        exportNumerical: vi.fn().mockResolvedValue("/out.npz"),
        cancelNumericalExport: vi.fn().mockResolvedValue(undefined)
    };
    window.images = host as unknown as NonNullable<typeof window.images>;
    wrapper = shallowMount(ImageWorkspace, {
        global: {
            stubs: {
                ...formStubs,
                ImageWidget: {
                    name: "ImageWidget",
                    props: ["widget"],
                    template: "<article><slot /></article>"
                },
                VideoView: defineComponent({
                    name: "VideoView",
                    setup(_, { expose }) {
                        expose({ captureFrame });
                        return () => null;
                    }
                })
            }
        }
    });
    const api = wrapper.vm as unknown as ImageWorkspaceAPI;
    await nextTick();
    return { api, host, captureFrame };
}

test("workspace actions safely ignore absent targets and restore existing images", async () => {
    const { api } = await setup();
    expect(api.focusImage("/missing")).toBe(false);
    api.showHistograms();
    api.managePolygons();
    api.compareImages();
    api.editImage("resize");
    api.zoomImage("in");
    await api.transformImage("rotate-right");
    api.adjustVideo();
    await api.captureVideoFrame();
    await api.exportNumerical(false);
    await api.cancelNumericalExport();
    api.add(source);
    await nextTick();
    expect(api.focusImage(source.path)).toBe(true);
    const widget = wrapper!.findComponent({ name: "ImageWidget" });
    widget.vm.$emit("minimize");
    await nextTick();
    expect(api.focusImage(source.path)).toBe(true);
    api.editImage("resize");
    expect(wrapper!.findComponent({ name: "ImageEditorDialog" }).exists()).toBe(
        false
    );
    await api.transformImage("flip-horizontal");
    expect(api.snapshot()[0]!.path).toBe(source.path);
});

test("numerical export reports host failures and cancellation failures without blocking retries", async () => {
    const { api, host } = await setup();
    api.add(source);
    await nextTick();
    host.exportNumerical.mockRejectedValueOnce(new Error("Disk full"));
    await api.exportNumerical(false);
    expect(wrapper!.emitted("scalingError")!.at(-1)).toEqual(["Disk full"]);
    let finish!: (path: string | null) => void;
    host.exportNumerical.mockImplementationOnce(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const pending = api.exportNumerical(false);
    await nextTick();
    host.cancelNumericalExport.mockRejectedValueOnce("Cancellation failed");
    await api.cancelNumericalExport();
    expect(wrapper!.emitted("scalingError")!.at(-1)).toEqual([
        "Cancellation failed"
    ]);
    await api.cancelNumericalExport();
    await api.cancelNumericalExport();
    expect(host.cancelNumericalExport).toHaveBeenCalledTimes(2);
    finish(null);
    await pending;
    await api.exportNumerical(false);
    expect(wrapper!.emitted("numericalExported")).toEqual([["/out.npz"]]);
});

test("image edits keep their original title and surface recoverable save and transform failures", async () => {
    const { api, host } = await setup();
    api.add(standard);
    await nextTick();
    api.editImage("resize");
    await nextTick();
    const editor = wrapper!.findComponent({ name: "ImageEditorDialog" });
    host.edit.mockRejectedValueOnce(new Error("Write failed"));
    editor.vm.$emit("apply", "data:image/png;base64,cG5n");
    await flushPromises();
    expect(editor.props("saveError")).toBe("Write failed");
    editor.vm.$emit("apply", "data:image/png;base64,cG5n");
    await flushPromises();
    expect(api.snapshot()[0]!.displayName).toBe("Source");
    host.transform.mockRejectedValueOnce(new Error("Transform failed"));
    await api.transformImage("rotate-right");
    expect(wrapper!.get("article").attributes()).toBeDefined();
    expect(
        wrapper!.findComponent({ name: "ImageWidget" }).props("widget").error
    ).toBe("Transform failed");
    let complete!: (image: ImageInfo) => void;
    host.transform.mockImplementationOnce(
        () =>
            new Promise(resolve => {
                complete = resolve;
            })
    );
    const pending = api.transformImage("rotate-right");
    await flushPromises();
    wrapper!.findComponent({ name: "ImageWidget" }).vm.$emit("close");
    await nextTick();
    complete(standard);
    await pending;
    expect(api.snapshot()).toEqual([]);
});

test("video actions capture frames, rotate and flip in place, and report capture failures", async () => {
    const { api, host, captureFrame } = await setup();
    api.add({
        ...source,
        path: "/movie.mp4",
        name: "movie.mp4",
        media: { kind: "video", mimeType: "video/mp4" }
    });
    await nextTick();
    await api.transformImage("flip-horizontal");
    expect(api.snapshot()[0]!.videoAppearance).toMatchObject({ flipX: true });
    await api.transformImage("rotate-right");
    await api.transformImage("flip-horizontal");
    await api.transformImage("flip-vertical");
    expect(api.snapshot()[0]!.videoAppearance).toMatchObject({
        rotation: 90,
        flipY: true,
        flipX: false
    });
    api.adjustVideo();
    await nextTick();
    const dialog = wrapper!.findComponent({ name: "VideoAdjustDialog" });
    expect(dialog.exists()).toBe(true);
    dialog.vm.$emit("close");
    await nextTick();
    expect(wrapper!.findComponent({ name: "VideoAdjustDialog" }).exists()).toBe(
        false
    );
    api.adjustVideo();
    await nextTick();
    wrapper!
        .findComponent({ name: "VideoAdjustDialog" })
        .vm.$emit("apply", defaultVideoAppearance());
    await nextTick();
    expect(api.snapshot()[0]!.videoAppearance).toEqual(
        defaultVideoAppearance()
    );
    captureFrame.mockImplementationOnce(() => {
        throw new Error("Decoder unavailable");
    });
    api.adjustVideo();
    expect(wrapper!.emitted("scalingError")!.at(-1)).toEqual([
        "Decoder unavailable"
    ]);
    host.edit.mockRejectedValueOnce("Frame write failed");
    await api.captureVideoFrame();
    expect(wrapper!.emitted("scalingError")!.at(-1)).toEqual([
        "Frame write failed"
    ]);
    await api.captureVideoFrame();
    expect(api.snapshot()).toHaveLength(2);
    expect(api.snapshot()[1]!.displayName).toBe("movie-frame-1.250s.png");
});

test("changing a linked source axis updates existing comparison slice graphs", async () => {
    const { api } = await setup();
    const distance = {
        label: "Distance",
        unit: "m" as const,
        origin: 10,
        spacing: 2
    };
    const index = {
        label: "Sample",
        unit: "pixel" as const,
        origin: 0,
        spacing: 1
    };
    const scientific = {
        ...source,
        axes: { row: distance, column: distance },
        axisOptions: {
            column: [
                { id: "distance", axis: distance },
                { id: "index", axis: index }
            ]
        }
    };
    api.add(scientific);
    api.add({ ...scientific, path: "/second.test", name: "Second" });
    await nextTick();
    const widgets = wrapper!.findAllComponents({ name: "ImageWidget" });
    for (const widget of widgets) {
        widget.vm.$emit("toggle-link");
    }
    await nextTick();
    const views = wrapper!.findAllComponents({ name: "ImageSliceView" });
    views[0]!.vm.$emit("slice", { orientation: "horizontal", index: 4 });
    await flushPromises();
    const graph = wrapper!
        .findAllComponents({ name: "ImageWidget" })
        .find(widget => widget.props("widget").graph)!;
    expect(graph.props("widget").graph.series).toHaveLength(2);
    views[0]!.vm.$emit("axis-select", { dimension: "column", id: "index" });
    await nextTick();
    expect(graph.props("widget").graph.series[0].source.axes.column.label).toBe(
        "Sample"
    );
    expect(graph.props("widget").graph.series[1].source.axes.column.label).toBe(
        "Distance"
    );
    expect(graph.props("widget").graph.data).toBeDefined();
});
