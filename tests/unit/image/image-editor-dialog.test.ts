// @vitest-environment jsdom
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, expect, test, vi, type MockInstance } from "vitest";
import { nextTick } from "vue";
import ImageEditorDialog from "../../../src/components/image/ImageEditorDialog.vue";
import { defaultDrawingSettings } from "../../../src/types/image-drawing";
import type { ImageEditorTool } from "../../../src/types/image-edit";
import { formStubs } from "../support/form-stubs";

let wrapper: VueWrapper | undefined;
let dataUrl: MockInstance<HTMLCanvasElement["toDataURL"]>;
let getContext: MockInstance<HTMLCanvasElement["getContext"]>;
const frames = new Map<number, FrameRequestCallback>();
let frame = 0;
const context = {
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "high",
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    fillStyle: "",
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([12, 34, 56, 255])
    })),
    putImageData: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    strokeRect: vi.fn(),
    rect: vi.fn(),
    closePath: vi.fn(),
    setLineDash: vi.fn()
};
const drawingControls = {
    name: "ImageDrawingControls",
    props: ["modelValue", "count"],
    emits: ["update:modelValue", "undo", "clear"],
    template:
        '<div><button aria-label="Undo drawing" @click="$emit(\'undo\')">Undo drawing</button><button aria-label="Clear drawing" @click="$emit(\'clear\')">Clear drawing</button><span>{{ count }} drawings</span></div>'
};

afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    frames.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "images");
});

/** Settle decoding and execute the latest coalesced animation frame. */
async function render() {
    await flushPromises();
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) {
        callback(0);
    }
    await nextTick();
}

/**
 * Mount with deterministic image decoding and an actual canvas-facing editor
 * controller.
 *
 * @param tool - Tool used by setup.
 * @param options - Operation settings, including any optional limits and
 * callbacks.
 * @returns Mount with deterministic image decoding and an actual canvas-facing
 * editor controller.
 */
async function setup(
    tool: ImageEditorTool,
    options: {
        svg?: boolean;
        width?: number;
        decode?: () => Promise<void>;
    } = {}
) {
    const editorSource = vi
        .fn()
        .mockResolvedValue("data:image/png;base64,AA==");
    window.images = { editorSource } as unknown as NonNullable<
        typeof window.images
    >;
    vi.stubGlobal(
        "Image",
        class {
            naturalWidth = options.width ?? 64;
            naturalHeight = 32;
            src = "";
            decode = options.decode ?? (() => Promise.resolve());
        }
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
        frames.set(++frame, callback);
        return frame;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.stubGlobal(
        "ResizeObserver",
        class {
            callback: ResizeObserverCallback;
            constructor(callback: ResizeObserverCallback) {
                this.callback = callback;
            }
            observe() {
                this.callback(
                    [
                        {
                            contentRect: { width: 516, height: 266 }
                        } as ResizeObserverEntry
                    ],
                    this as unknown as ResizeObserver
                );
            }
            unobserve() {}
            disconnect() {}
        }
    );
    getContext = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    dataUrl = vi
        .spyOn(HTMLCanvasElement.prototype, "toDataURL")
        .mockReturnValue("data:image/png;base64,cG5n");
    HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
    HTMLCanvasElement.prototype.hasPointerCapture = vi.fn(() => true);
    HTMLCanvasElement.prototype.releasePointerCapture = vi.fn();
    vi.spyOn(
        HTMLCanvasElement.prototype,
        "getBoundingClientRect"
    ).mockReturnValue({ left: 0, top: 0, width: 64, height: 32 } as DOMRect);
    wrapper = mount(ImageEditorDialog, {
        props: {
            image: {
                path: options.svg ? "/image.svg" : "/image.png",
                name: "Image",
                pluginId: "nova.raster",
                pluginName: "Raster",
                previewDataUrl: "data:image/png;base64,AA=="
            },
            initialTool: tool,
            saving: false
        },
        global: {
            stubs: {
                ...formStubs,
                QCheckbox: {
                    name: "QCheckbox",
                    props: ["label", "modelValue"],
                    emits: ["update:modelValue"],
                    template:
                        '<input type="checkbox" :aria-label="label" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />'
                },
                QSlider: {
                    name: "QSlider",
                    props: ["modelValue"],
                    emits: ["update:modelValue"],
                    template:
                        '<input type="range" :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))" />'
                },
                ImageDrawingControls: drawingControls,
                ClassificationBanner: true,
                ImagePreviewControls: true
            }
        }
    });
    await render();
    return { editorSource };
}
async function click(label: string) {
    await wrapper!
        .findAll("button")
        .find(button => button.text() === label)!
        .trigger("click");
    await render();
}
async function pointer(type: string, x = 10, y = 10, id = 1, button = 0) {
    const event = new MouseEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        button
    });
    Object.defineProperty(event, "pointerId", { value: id });
    wrapper!.get("canvas").element.dispatchEvent(event);
    await render();
}
async function tool(value: ImageEditorTool) {
    await wrapper!.get('select[aria-label="Editing tool"]').setValue(value);
    await render();
}

test("editor resizes proportionally, supports independent dimensions, resets and exports", async () => {
    await setup("resize");
    await wrapper!.get('input[aria-label="Width (pixels)"]').setValue("128");
    await render();
    expect(wrapper!.text()).toContain("128 × 64");
    await wrapper!.get('input[aria-label="Height (pixels)"]').setValue("16");
    await render();
    expect(wrapper!.text()).toContain("32 × 16");
    await wrapper!.get('input[aria-label="Lock aspect ratio"]').setValue(false);
    await wrapper!.get('input[aria-label="Width (pixels)"]').setValue("80");
    await render();
    expect(wrapper!.text()).toContain("80 × 16");
    await click("2× original");
    expect(wrapper!.text()).toContain("128 × 64");
    await click("Undo");
    expect(wrapper!.text()).toContain("64 × 32 → 64 × 32");
    await click("Redo");
    expect(wrapper!.text()).toContain("128 × 64");
    await wrapper!.get('select[aria-label="Resampling"]').setValue("nearest");
    await render();
    expect(context.imageSmoothingEnabled).toBe(false);
    await tool("transparency");
    await wrapper!.get('input[aria-label="Image opacity"]').setValue("50");
    await render();
    expect(context.globalAlpha).toBe(0.5);
    await click("Apply");
    expect(wrapper!.emitted("apply")).toEqual([["data:image/png;base64,cG5n"]]);
    await click("Reset All");
    expect(wrapper!.text()).toContain("64 × 32 → 64 × 32");
    await click("Cancel");
    await wrapper!.get('[aria-label="Close image editor"]').trigger("click");
    wrapper!.findComponent(formStubs.QDialog).vm.$emit("hide");
    expect(wrapper!.emitted("close")).toHaveLength(3);
});

test("erase gestures ignore other pointers, cancel interrupted marks, and retain dialog history", async () => {
    await setup("erase");
    await pointer("pointerdown", 0, 0, 1, 2);
    await pointer("pointermove");
    await pointer("pointerup");
    await pointer("pointerdown");
    await pointer("pointerdown");
    await pointer("pointermove", 20, 20, 2);
    await pointer("pointerup", 20, 20, 2);
    await pointer("pointercancel", 20, 20, 2);
    await pointer("pointermove", 20, 20);
    await pointer("pointerup", 30, 30);
    await click("Undo Stroke");
    await pointer("pointerdown");
    await pointer("pointercancel");
    await pointer("pointerdown");
    await pointer("pointerup");
    await click("Clear Erasing");
    await pointer("pointerdown");
    window.dispatchEvent(
        new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            cancelable: true
        })
    );
    await render();
    await pointer("pointerup");
    window.dispatchEvent(
        new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            cancelable: true
        })
    );
    await render();
    window.dispatchEvent(
        new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            shiftKey: true,
            cancelable: true
        })
    );
    await render();
    expect(
        wrapper!
            .findAll("button")
            .find(button => button.text() === "Undo Stroke")!
            .attributes("disabled")
    ).toBeUndefined();
});

test("drawing shapes support fill-only, stroke updates and separate drawing undo", async () => {
    await setup("draw");
    const controls = wrapper!.findComponent(drawingControls);
    const settings = {
        ...defaultDrawingSettings(),
        shape: "rectangle",
        outline: false,
        fill: false
    };
    controls.vm.$emit("update:modelValue", settings);
    await render();
    await pointer("pointerdown");
    expect(wrapper!.text()).toContain("0 drawings");
    controls.vm.$emit("update:modelValue", { ...settings, fill: true });
    await render();
    await pointer("pointerdown");
    await pointer("pointermove", 20, 20);
    await pointer("pointermove", 30, 25);
    await pointer("pointerup", 40, 30);
    expect(wrapper!.text()).toContain("1 drawings");
    await wrapper!.get('[aria-label="Undo drawing"]').trigger("click");
    await render();
    expect(wrapper!.text()).toContain("0 drawings");
    controls.vm.$emit("update:modelValue", {
        ...defaultDrawingSettings(),
        shape: "brush"
    });
    await render();
    await pointer("pointerdown");
    await pointer("pointerup");
    await wrapper!.get('[aria-label="Clear drawing"]').trigger("click");
    await render();
    expect(wrapper!.text()).toContain("0 drawings");
});

test("background sampling uses original pixels and SVG decoding bypasses the host", async () => {
    const { editorSource } = await setup("background", { svg: true });
    expect(editorSource).not.toHaveBeenCalled();
    await pointer("pointerdown", 64, 32);
    expect(
        (
            wrapper!.get('input[aria-label="Background color"]')
                .element as HTMLInputElement
        ).value
    ).toBe("#0c2238");
    await tool("brightness");
    await pointer("pointerdown");
    await wrapper!.setProps({ saveError: "Disk full" });
    expect(wrapper!.text()).toContain("Disk full");
    await click("Reset All");
    expect(wrapper!.text()).not.toContain("Disk full");
});

test("decode and allocation failures remain visible and block applying invalid output", async () => {
    await setup("resize", { width: 16385 });
    expect(wrapper!.text()).toContain("source exceeds");
    wrapper!.unmount();
    wrapper = undefined;
    await setup("resize", {
        decode: () => Promise.reject("Decoder unavailable")
    });
    expect(wrapper!.text()).toContain("Decoder unavailable");
    wrapper!.unmount();
    wrapper = undefined;
    await setup("resize");
    dataUrl.mockReturnValueOnce("data:,");
    await click("Apply");
    expect(wrapper!.text()).toContain("Unable to allocate");
    getContext.mockReturnValueOnce(null);
    await click("Apply");
    expect(wrapper!.text()).toContain("Image editing is unavailable");
    await click("Reset All");
    await wrapper!.get('input[aria-label="Width (pixels)"]').setValue("0");
    await render();
    expect(wrapper!.text()).toContain("positive integer dimensions");
});
