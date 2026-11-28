// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { computed, effectScope, ref } from "vue";
import { useFormationProducts } from "../../../src/composables/useFormationProducts";
import Navigator from "../../../src/components/workspace/FormationNavigator.vue";
import { mount } from "@vue/test-utils";

test("missing formation products and unrelated navigation keys do not open windows", async () => {
    const scope = effectScope();
    const add = vi.fn();
    const restore = vi.fn();
    const products = scope.run(() =>
        useFormationProducts(
            ref([]),
            computed(() => undefined),
            add,
            restore
        )
    )!;
    const wrapper = mount(Navigator, {
        props: {
            name: "sample",
            products: [
                {
                    id: "final",
                    title: "Final",
                    description: "Output",
                    previewDataUrl: "preview"
                }
            ],
            selected: "final"
        },
        global: { stubs: { QBtn: true } }
    });
    try {
        products.openFormationProduct("missing");
        expect(add).not.toHaveBeenCalled();
        expect(restore).not.toHaveBeenCalled();
        await wrapper.get("li button").trigger("keydown", { key: "Tab" });
        expect(wrapper.emitted("select")).toBeUndefined();
    } finally {
        wrapper.unmount();
        scope.stop();
    }
});
