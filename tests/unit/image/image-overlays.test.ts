import { mount } from "@vue/test-utils";
// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { nextTick } from "vue";
import ImageAxes from "../../../src/components/image/ImageAxes.vue";
import CropOverlay from "../../../src/components/image/ImageCropOverlay.vue";
import RegionOverlay from "../../../src/components/image/ImageRegionOverlay.vue";

function viewport() {
    const element = document.createElement("div");
    element.setPointerCapture = vi.fn();
    element.releasePointerCapture = vi.fn();
    element.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    return element;
}
const rect = { left: 0, top: 0, width: 100, height: 100 };

/**
 * Public overlay controllers invoked by ImageSliceView's viewport events.
 *
 * @param wrapper - Wrapper used by region.
 * @returns Public overlay controllers invoked by ImageSliceView's viewport
 * events.
 */
function region(wrapper: { vm: unknown }) {
    return wrapper.vm as {
        polygonClick(event: MouseEvent): void;
        finishPolygon(): void;
        movePointer(event: PointerEvent): void;
        leavePointer(): void;
        polygonKeyboard(event: KeyboardEvent): void;
    };
}

function crop(wrapper: { vm: unknown }) {
    return wrapper.vm as {
        startCrop(event: PointerEvent): void;
        endCrop(event: PointerEvent): void;
        cropKeyboard(event: KeyboardEvent): void;
    };
}

test("polygon drawing rejects empty and duplicate vertices and closes near its starting point", async () => {
    let point: { row: number; column: number } | undefined;
    const wrapper = mount(RegionOverlay, {
        props: {
            drawing: true,
            sourceWidth: 100,
            sourceHeight: 100,
            rect,
            viewport: viewport(),
            pointAt: () => point
        }
    });
    const click = () =>
        region(wrapper).polygonClick(new MouseEvent("click", { detail: 1 }));

    try {
        click();
        region(wrapper).finishPolygon();
        await nextTick();
        expect(wrapper.text()).toContain("3–256");
        for (const next of [
            { row: 10, column: 10 },
            { row: 10, column: 10 },
            { row: 10, column: 40 },
            { row: 40, column: 40 }
        ]) {
            point = next;
            click();
        }
        await nextTick();
        expect(wrapper.findAll("circle")).toHaveLength(3);
        region(wrapper).movePointer(
            new MouseEvent("pointermove") as PointerEvent
        );
        await nextTick();
        region(wrapper).leavePointer();
        point = { row: 10.1, column: 10.1 };
        click();
        expect(wrapper.emitted("region")?.[0]?.[0]).toHaveLength(3);
        region(wrapper).polygonKeyboard(
            new KeyboardEvent("keydown", { key: "Escape" })
        );
        expect(wrapper.emitted("cancelRegion")).toHaveLength(1);
        await wrapper.setProps({ drawing: false } as Record<string, unknown>);
        click();
        region(wrapper).finishPolygon();
        region(wrapper).polygonKeyboard(
            new KeyboardEvent("keydown", { key: "Enter" })
        );
        expect(wrapper.emitted("region")).toHaveLength(1);
    } finally {
        wrapper.unmount();
    }
});

test("polygon drafts enforce the vertex budget, support undo, and ignore double clicks", async () => {
    let point = { row: 0, column: 0 };
    const wrapper = mount(RegionOverlay, {
        props: {
            drawing: true,
            sourceWidth: 100,
            sourceHeight: 100,
            rect,
            viewport: viewport(),
            pointAt: () => point
        }
    });

    try {
        region(wrapper).polygonClick(new MouseEvent("click", { detail: 2 }));
        for (let i = 0; i < 257; i++) {
            point = i
                ? { row: 50 + i / 100, column: 50 + i / 100 }
                : { row: 0, column: 0 };
            region(wrapper).polygonClick(
                new MouseEvent("click", { detail: 1 })
            );
        }
        await nextTick();
        expect(wrapper.findAll("circle")).toHaveLength(256);
        expect(wrapper.text()).toContain("maximum 256");
        region(wrapper).polygonKeyboard(
            new KeyboardEvent("keydown", { key: "Delete" })
        );
        await nextTick();
        expect(wrapper.findAll("circle")).toHaveLength(255);
        expect(wrapper.text()).not.toContain("maximum 256");
    } finally {
        wrapper.unmount();
    }
});

test("crop drags ignore invalid pointers and expose cancellation and confirmation shortcuts", async () => {
    const element = viewport();
    let point: { row: number; column: number } | undefined;
    const wrapper = mount(CropOverlay, {
        props: {
            cropping: true,
            sourceWidth: 100,
            sourceHeight: 100,
            rect,
            viewport: element,
            pointAt: () => point
        }
    });
    const event = (id: number, x = 10, y = 10, button = 0) =>
        Object.assign(
            new MouseEvent("pointerdown", { button, clientX: x, clientY: y }),
            { pointerId: id }
        ) as PointerEvent;

    try {
        crop(wrapper).startCrop(event(1));
        point = { row: 10, column: 10 };
        crop(wrapper).startCrop(event(1, 10, 10, 2));
        crop(wrapper).startCrop(event(1));
        crop(wrapper).endCrop(event(2, 20, 30));
        crop(wrapper).endCrop(event(1, 10, 10));
        await nextTick();
        expect(wrapper.find(".crop-rectangle").exists()).toBe(false);
        crop(wrapper).startCrop(event(1));
        crop(wrapper).endCrop(event(1, 20, 30));
        await nextTick();
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("crop")?.[0]?.[0]).toMatchObject({
            left: 10,
            top: 10,
            width: 10,
            height: 20
        });
        await wrapper.findAll("button")[1]!.trigger("click");
        crop(wrapper).cropKeyboard(
            new KeyboardEvent("keydown", { key: "Escape" })
        );
        expect(wrapper.emitted("cancelCrop")).toHaveLength(2);
        const enter = new KeyboardEvent("keydown", { key: "Enter" });
        Object.defineProperty(enter, "target", { value: element });
        crop(wrapper).cropKeyboard(enter);
        expect(wrapper.emitted("crop")).toHaveLength(2);
        await wrapper.setProps({ cropping: false } as Record<string, unknown>);
        crop(wrapper).cropKeyboard(enter);
        expect(wrapper.emitted("crop")).toHaveLength(2);
    } finally {
        wrapper.unmount();
    }
});

test("single-pixel image axes render centered labels without invalid coordinates", () => {
    const wrapper = mount(ImageAxes, {
        props: {
            width: 1,
            height: 1,
            rect,
            axes: {
                row: { label: "Range", unit: "m", origin: -5, spacing: 2 },
                column: { label: "Azimuth", unit: "m", origin: 10, spacing: 1 }
            }
        }
    });
    try {
        expect(wrapper.findAll("svg")).toHaveLength(2);
        expect(wrapper.text()).toContain("Range (m)");
        expect(wrapper.find(".axis-x g text").attributes("text-anchor")).toBe(
            "middle"
        );
        expect(wrapper.html()).not.toContain("NaN");
    } finally {
        wrapper.unmount();
    }
});

test("geographic axis ticks retain enough precision to distinguish nearby longitudes", () => {
    const wrapper = mount(ImageAxes, {
        props: {
            width: 8,
            height: 4,
            rect,
            axes: {
                row: {
                    label: "Latitude",
                    unit: "degree",
                    origin: 39.99,
                    spacing: -0.02
                },
                column: {
                    label: "Longitude",
                    unit: "degree",
                    origin: -119.995,
                    spacing: 0.01
                }
            }
        }
    });
    try {
        expect(wrapper.get(".axis-x").text()).toContain("-119.995");
        expect(wrapper.get(".axis-x").text()).toContain("-119.925");
    } finally {
        wrapper.unmount();
    }
});
