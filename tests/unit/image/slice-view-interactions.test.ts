// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import SliceView from "../../../src/components/image/ImageSliceView.vue";

let resize: (
    entries: { contentRect: { width: number; height: number } }[]
) => void;
function setup(width = 100, height = 100) {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: typeof resize) {
                resize = callback;
            }
            observe() {
                resize([{ contentRect: { width: 100, height: 100 } }]);
            }
            disconnect() {}
        }
    );
    const wrapper = mount(SliceView, {
        props: {
            image: {
                name: "sample",
                path: "/sample",
                pluginId: "test",
                pluginName: "Test",
                width,
                height,
                previewDataUrl: "preview"
            },
            enabled: true,
            drawing: true
        }
    });
    const viewport = wrapper.get(".slice-viewport");
    viewport.element.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    return { wrapper, viewport };
}
afterEach(() => vi.unstubAllGlobals());

test("slice keyboard navigation switches orientation, supports Shift, and clamps to image limits", async () => {
    const { wrapper } = setup();
    try {
        await nextTick();
        const horizontal = wrapper.get(".slice-strip-left");
        await horizontal.trigger("keydown", { key: "ArrowDown" });
        expect(wrapper.get(".slice-index").text()).toBe("Row 51");
        await horizontal.trigger("keydown", { key: "ArrowUp", shiftKey: true });
        expect(wrapper.get(".slice-index").text()).toBe("Row 41");
        const vertical = wrapper.get(".slice-strip-bottom");
        await vertical.trigger("keydown", {
            key: "ArrowRight",
            shiftKey: true
        });
        expect(wrapper.get(".slice-index").text()).toBe("Column 60");
        for (let i = 0; i < 10; i++) {
            await vertical.trigger("keydown", {
                key: "ArrowRight",
                shiftKey: true
            });
        }
        expect(wrapper.get(".slice-index").text()).toBe("Column 99");
        await vertical.trigger("keydown", { key: "Tab" });
        expect(wrapper.get(".slice-index").text()).toBe("Column 99");
    } finally {
        wrapper.unmount();
    }
});

test("viewport gesture cancellation, invalid draft completion, and letterbox clicks remain safe", async () => {
    const { wrapper, viewport } = setup(200, 100);
    try {
        await nextTick();
        await viewport.trigger("pointercancel");
        viewport.element.dispatchEvent(
            new MouseEvent("click", { detail: 1, clientX: 5, clientY: 5 })
        );
        await nextTick();
        expect(wrapper.find(".draft-polygon").exists()).toBe(false);
        await viewport.trigger("dblclick");
        expect(wrapper.text()).toContain("3–256");
        await wrapper.setProps({ drawing: false } as Record<string, unknown>);
        viewport.element.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 40, clientY: 40 })
        );
        resize([{ contentRect: { width: 90, height: 90 } }]);
        await nextTick();
        expect(wrapper.emitted("slice")).toBeUndefined();
    } finally {
        wrapper.unmount();
    }
    const empty = setup(0, 0);
    try {
        empty.viewport.element.dispatchEvent(
            new MouseEvent("click", {
                detail: 1,
                clientX: 5,
                clientY: 5
            })
        );
        await empty.wrapper
            .get(".slice-strip-left")
            .trigger("keydown", { key: "ArrowDown" });
        expect(empty.wrapper.find(".slice-index").exists()).toBe(false);
        expect(empty.wrapper.emitted("region")).toBeUndefined();
    } finally {
        empty.wrapper.unmount();
    }
});
