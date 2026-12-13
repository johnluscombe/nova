import { mount } from "@vue/test-utils";
import { expect, test, vi } from "vitest";
// @vitest-environment jsdom
import { nextTick } from "vue";
import type { PolygonPoint } from "@nova/plugin-sdk";
import ImageMeasurementOverlay from "../../../src/components/image/ImageMeasurementOverlay.vue";
import { formStubs } from "../support/form-stubs";

/**
 * Click source points through the same coordinate mapper used by the image
 * viewport.
 *
 * @param tool - Tool used by setup.
 * @returns Click source points through the same coordinate mapper used by the
 * image viewport.
 */
function setup(tool: "distance" | "angle" | "area") {
    const pointAt = vi.fn<(event: MouseEvent) => PolygonPoint | undefined>();
    const wrapper = mount(ImageMeasurementOverlay, {
        props: {
            tool,
            pointAt,
            sourceWidth: 1000,
            sourceHeight: 1000,
            rect: { left: 0, top: 0, width: 1000, height: 1000 }
        },
        global: { stubs: formStubs }
    });
    const click = async (row: number, column: number) => {
        pointAt.mockReturnValueOnce({ row, column });
        await wrapper.trigger("click");
    };
    return { wrapper, pointAt, click };
}

test("distance and angle measurements finish automatically, restart and undo", async () => {
    const { wrapper, click, pointAt } = setup("distance");
    wrapper.element.dispatchEvent(new MouseEvent("click", { detail: 2 }));
    await nextTick();
    expect(pointAt).not.toHaveBeenCalled();
    await wrapper.trigger("click");
    expect(wrapper.findAll("circle")).toHaveLength(0);
    await wrapper.trigger("keydown", { key: "Enter" });
    expect(wrapper.text()).toContain("distinct points");
    await click(0, 0);
    await click(0, 0);
    expect(wrapper.findAll("circle")).toHaveLength(1);
    await click(3, 4);
    expect(wrapper.get(".measurement-value").text()).toContain("5");
    await wrapper.trigger("keydown", { key: "Enter" });
    await click(10, 10);
    expect(wrapper.findAll("circle")).toHaveLength(1);
    await wrapper.trigger("keydown", { key: "Backspace" });
    expect(wrapper.findAll("circle")).toHaveLength(0);
    await wrapper.setProps({ tool: "angle" } as Partial<
        InstanceType<typeof ImageMeasurementOverlay>["$props"]
    >);
    await click(0, 10);
    await click(0, 0);
    await click(10, 0);
    expect(wrapper.get(".measurement-value").text()).toContain("90");
    await wrapper.trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("close")).toHaveLength(1);
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Close measurement")!
        .trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(2);
    wrapper.unmount();
});

test("area completion validates polygons and closes near the first vertex", async () => {
    const { wrapper, click } = setup("area");
    await click(0, 0);
    await click(0, 100);
    await wrapper.trigger("dblclick");
    expect(wrapper.text()).toContain("3–256 vertices");
    await click(100, 100);
    await click(1, 1);
    expect(wrapper.find("polygon").exists()).toBe(true);
    expect(wrapper.get(".measurement-value").text()).toContain("5,000");
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Clear measurement")!
        .trigger("click");
    expect(wrapper.findAll("circle")).toHaveLength(0);
    await click(0, 0);
    await click(100, 100);
    await click(0, 100);
    await click(100, 0);
    await wrapper.trigger("keydown", { key: "Enter" });
    expect(wrapper.find("polygon").exists()).toBe(false);
    await wrapper.trigger("keydown", { key: "Delete" });
    expect(wrapper.findAll("circle")).toHaveLength(3);
    wrapper.unmount();
});

test("measurement vertex limits preserve bounded geometry", async () => {
    const { wrapper, click } = setup("area");
    for (let index = 0; index < 257; index++) {
        await click(Math.floor(index / 32) * 20, (index % 32) * 20);
    }
    expect(wrapper.findAll("circle")).toHaveLength(256);
    expect(wrapper.text()).toContain("Maximum 256 vertices");
    wrapper.unmount();
});
