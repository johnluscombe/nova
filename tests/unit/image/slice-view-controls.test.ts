// @vitest-environment jsdom
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, defineComponent } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import ImageSliceView from "../../../src/components/image/ImageSliceView.vue";
import type { ImageInfo } from "../../../src/types/image";
import { formStubs } from "../support/form-stubs";

const mocked = vi.hoisted(() => ({ pixel: vi.fn() }));
vi.mock("../../../src/utils/image-pixel", () => ({
    previewPixel: mocked.pixel
}));
let wrapper: VueWrapper | undefined;
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, "images");
});
const axis = { label: "Time", unit: "s" as const, origin: 0, spacing: 1 };
const image: ImageInfo = {
    name: "source",
    path: "/source.test",
    pluginId: "reader",
    pluginName: "Reader",
    width: 64,
    height: 64,
    supportsSourcePixels: true,
    axes: { row: axis, column: { ...axis, label: "Frequency", unit: "Hz" } }
};
const overlay = defineComponent({
    template: "<div />",
    methods: {
        startCrop() {},
        endCrop() {},
        cancelCropDrag() {},
        moveCrop() {},
        cropKeyboard() {},
        polygonClick() {},
        finishPolygon() {},
        polygonKeyboard() {},
        movePointer() {},
        leavePointer() {}
    }
});
async function setup(source = image) {
    vi.useFakeTimers();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: ResizeObserverCallback) {
                this.callback = callback;
            }
            callback: ResizeObserverCallback;
            observe() {
                this.callback(
                    [
                        {
                            contentRect: { width: 640, height: 640 }
                        } as ResizeObserverEntry
                    ],
                    this as unknown as ResizeObserver
                );
            }
            disconnect() {}
        }
    );
    mocked.pixel.mockReset().mockResolvedValue({
        value: 2,
        valueLabel: "Color",
        hex: "#123456",
        rgba: [18, 52, 86, 255]
    });
    const pixel = vi.fn().mockResolvedValue({
        value: 2,
        valueLabel: "Power",
        coordinates: [
            {
                label: "Time",
                unit: "s",
                value: 3,
                dimension: "row",
                axisId: "time"
            },
            {
                label: "Index",
                unit: "pixel",
                value: 3,
                dimension: "row",
                axisId: "index"
            },
            { label: "Extra", unit: "m", value: 4 }
        ]
    });
    window.images = { pixel } as unknown as NonNullable<typeof window.images>;
    wrapper = mount(ImageSliceView, {
        props: {
            image: source,
            enabled: true,
            inspect: true,
            axes: true,
            navigation: { x: 0.5, y: 0.5, zoom: 2 }
        },
        global: {
            stubs: {
                ...formStubs,
                ImageAxes: { name: "ImageAxes", template: "<div />" },
                ImageRegionOverlay: overlay,
                ImageCropOverlay: overlay
            }
        }
    });
    const viewport = wrapper.get(".slice-viewport");
    viewport.element.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 640, height: 640 }) as DOMRect;
    (viewport.element as HTMLElement).setPointerCapture = vi.fn();
    await nextTick();
    return { pixel, viewport };
}
async function pointer(type = "pointermove", x = 300, y = 300) {
    const event = new MouseEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true
    });
    Object.defineProperty(event, "pointerId", { value: 1 });
    wrapper!.get(".slice-viewport").element.dispatchEvent(event);
    await nextTick();
}

test("slice viewport keyboard navigation and axis choices publish source-independent changes", async () => {
    const { viewport } = await setup();
    for (const key of [
        "+",
        "=",
        "-",
        "0",
        "Home",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown"
    ]) {
        await viewport.trigger("keydown", { key });
    }
    expect(wrapper!.emitted("navigation")).toHaveLength(9);
    await viewport.trigger("keydown", { key: "Escape" });
    expect(wrapper!.emitted("navigation")).toHaveLength(9);
    wrapper!
        .findComponent({ name: "ImageAxes" })
        .vm.$emit("select", { dimension: "row", id: "time" });
    expect(wrapper!.emitted("axisSelect")).toEqual([
        [{ dimension: "row", id: "time" }]
    ]);
    await wrapper!.setProps({ navigation: { x: 0.5, y: 0.5, zoom: 1 } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(wrapper!.get('[aria-label="Zoom level"]').classes()).toContain(
        "is-faded"
    );
    await wrapper!.setProps({ drawing: true });
    await viewport.trigger("keydown", { key: "+" });
    viewport.element.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    await nextTick();
    expect(wrapper!.emitted("navigation")).toHaveLength(9);
});

test("source coordinate readout follows the chosen axis and retains unclassified coordinates", async () => {
    await setup({
        ...image,
        axisOptions: {
            row: [
                { id: "time", axis },
                {
                    id: "index",
                    axis: { ...axis, label: "Index", unit: "pixel" }
                }
            ]
        },
        axisSelection: { row: "index" }
    });
    await pointer();
    await vi.advanceTimersByTimeAsync(150);
    expect(wrapper!.text()).toContain("Index: 3 pixel");
    expect(wrapper!.text()).toContain("Extra: 4 m");
    expect(wrapper!.text()).not.toContain("Time: 3 s");
    await wrapper!.setProps({
        image: { ...image, axisSelection: { row: "deleted" } }
    });
    await pointer();
    await vi.advanceTimersByTimeAsync(150);
    expect(wrapper!.text()).toContain("Time: 3 s");
});

test("standard image eyedropper pins, copies, resumes live colors and reports sampling errors", async () => {
    await setup({
        ...image,
        path: "/source.png",
        pluginId: "nova.raster",
        supportsSourcePixels: false
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText }
    });
    try {
        await pointer();
        await vi.advanceTimersByTimeAsync(150);
        await pointer("click");
        expect(wrapper!.text()).toContain("Color pinned");
        await wrapper!.get(".pixel-readout button").trigger("click");
        await nextTick();
        expect(writeText).toHaveBeenCalledWith("#123456");
        expect(wrapper!.text()).toContain("Copied");
        await pointer("click");
        expect(wrapper!.text()).toContain("Click image to pin");
        await pointer("click", -500, -500);
        mocked.pixel.mockRejectedValueOnce(new Error("Decode failed"));
        await pointer("click");
        expect(wrapper!.text()).toContain("#123456");
        mocked.pixel.mockRejectedValueOnce("Decode failed");
        await pointer("click");
    } finally {
        Reflect.deleteProperty(navigator, "clipboard");
    }
});
