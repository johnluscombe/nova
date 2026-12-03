// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { expect, test, vi } from "vitest";
import ImageComparisonDialog from "../../../src/components/comparison/ImageComparisonDialog.vue";
import type { ImageWindow } from "../../../src/types/image-window";
import { formStubs } from "../support/form-stubs";

const images: ImageWindow[] = [1, 2, 3].map(id => ({
    id,
    image: {
        name: `Image ${id}`,
        path: `/image${id}`,
        pluginId: "reader",
        pluginName: "Reader"
    },
    rect: { x: 0, y: 0, width: 100, height: 100 },
    minimized: false,
    maximized: false,
    z: id
}));
const global = {
    stubs: {
        ...formStubs,
        QSpace: true,
        QSlider: {
            name: "QSlider",
            props: ["modelValue"],
            emits: ["update:modelValue"],
            template:
                '<input type="range" :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))" />'
        },
        QBtnToggle: {
            name: "QBtnToggle",
            props: ["modelValue"],
            emits: ["update:modelValue"],
            template:
                "<button @click=\"$emit('update:modelValue', 'side-by-side')\">Side by side</button>"
        },
        ImageSliceView: {
            name: "ImageSliceView",
            props: ["navigation", "image"],
            emits: ["navigation"],
            template: '<div class="comparison-preview">{{ image.name }}</div>'
        },
        ClassificationBanner: true
    }
};

test("comparison selectors avoid duplicate images, share navigation, and reset to fit", async () => {
    const wrapper = mount(ImageComparisonDialog, {
        props: { images, activeId: 1 },
        global
    });
    await wrapper.get('select[aria-label="Right image"]').setValue("1");
    expect(
        wrapper.get('[aria-label="Left comparison image"]').text()
    ).toContain("Image 2");
    expect(
        wrapper.get('[aria-label="Right comparison image"]').text()
    ).toContain("Image 1");
    await wrapper.get('select[aria-label="Left image"]').setValue("1");
    expect(
        wrapper.get('[aria-label="Right comparison image"]').text()
    ).toContain("Image 2");
    const previews = wrapper.findAllComponents({ name: "ImageSliceView" });
    previews[0]!.vm.$emit("navigation", { x: 0.2, y: 0.3, zoom: 4 });
    await nextTick();
    expect(previews[1]!.props("navigation")).toEqual({
        x: 0.2,
        y: 0.3,
        zoom: 4
    });
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Fit")!
        .trigger("click");
    expect(previews[1]!.props("navigation").zoom).toBe(1);
    await wrapper.get('[aria-label="Swap comparison images"]').trigger("click");
    await wrapper.get('input[aria-label="Comparison divider"]').setValue("70");
    expect(wrapper.get('[role="slider"]').attributes("aria-valuenow")).toBe(
        "70"
    );
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Side by side")!
        .trigger("click");
    expect(wrapper.find(".comparison-divider").exists()).toBe(false);
    await wrapper.get('[aria-label="Close comparison"]').trigger("click");
    wrapper
        .findComponent(formStubs.QDialog)
        .vm.$emit("update:modelValue", false);
    expect(wrapper.emitted("close")).toHaveLength(2);
    wrapper.unmount();
});

test("divider dragging requires pointer capture and keyboard input stays bounded", async () => {
    const wrapper = mount(ImageComparisonDialog, { props: { images }, global });
    const divider = wrapper.get(".comparison-divider");
    const capture = vi.fn();
    let captured = false;
    (divider.element as HTMLElement).setPointerCapture = capture;
    (divider.element as HTMLElement).hasPointerCapture = () => captured;
    wrapper.get(".comparison-stage").element.getBoundingClientRect = () =>
        ({ left: 10, width: 100 }) as DOMRect;
    const pointer = async (type: string, button = 0) => {
        const event = new MouseEvent(type, { clientX: 85, button });
        Object.defineProperty(event, "pointerId", { value: 1 });
        divider.element.dispatchEvent(event);
        await nextTick();
    };
    await pointer("pointerdown", 2);
    expect(capture).not.toHaveBeenCalled();
    await pointer("pointermove");
    expect(divider.attributes("aria-valuenow")).toBe("50");
    captured = true;
    await pointer("pointerdown");
    expect(divider.attributes("aria-valuenow")).toBe("75");
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End", "Escape"]) {
        await divider.trigger("keydown", { key, shiftKey: true });
    }
    expect(divider.attributes("aria-valuenow")).toBe("100");
    wrapper.unmount();
});
