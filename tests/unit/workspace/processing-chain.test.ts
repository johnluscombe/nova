// @vitest-environment jsdom
import { mount, flushPromises } from "@vue/test-utils";
import { expect, test } from "vitest";
import ProcessingChain from "../../../src/components/workspace/ProcessingChain.vue";

const products = ["input", "intermediate", "final"].map(id => ({
    id,
    title: id,
    path: `/${id}.png`,
    previewDataUrl: "data:image/png;base64,AA=="
}));

test("processing slides support mouse selection, bounded keyboard navigation, and focus", async () => {
    const wrapper = mount(ProcessingChain, {
        props: { products, selected: "input", name: "Source" },
        attachTo: document.body
    });
    const slides = wrapper.findAll("ol button");
    expect(slides[0]!.attributes("aria-current")).toBe("step");
    await slides[1]!.trigger("click");
    expect(wrapper.emitted("select")!.at(-1)).toEqual(["intermediate"]);
    for (const [index, key, target] of [
        [0, "ArrowUp", 0],
        [0, "ArrowDown", 1],
        [1, "ArrowRight", 2],
        [2, "ArrowLeft", 1],
        [2, "ArrowDown", 2],
        [1, "Home", 0],
        [0, "End", 2]
    ] as const) {
        await slides[index]!.trigger("keydown", { key });
        await flushPromises();
        expect(wrapper.emitted("select")!.at(-1)).toEqual([
            products[target]!.id
        ]);
        expect(document.activeElement).toBe(slides[target]!.element);
    }
    const count = wrapper.emitted("select")!.length;
    await slides[0]!.trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("select")).toHaveLength(count);
    await wrapper.get('[aria-label="Close processing chain"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    wrapper.unmount();
});
