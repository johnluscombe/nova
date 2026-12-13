// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import ImageAxes from "../../../src/components/image/ImageAxes.vue";

const axis = { label: "Distance", unit: "m" as const, origin: 0, spacing: 1 };

test.each([
    [0.00001, "1.0e-5"],
    [123456789, "123456789"],
    [1.123456, "1.123"]
])(
    "row axis formats coordinate %s within the title gutter",
    (origin, label) => {
        const wrapper = mount(ImageAxes, {
            props: {
                axes: { row: { ...axis, origin }, column: axis },
                width: 1,
                height: 1,
                rect: { left: 0, top: 0, width: 300, height: 300 }
            }
        });
        try {
            expect(wrapper.get(".axis-y g text").text()).toBe(label);
            if (label.length > 7) {
                expect(
                    wrapper.get(".axis-y g text").attributes("textLength")
                ).toBe("38");
            }
        } finally {
            wrapper.unmount();
        }
    }
);

test("axis choices forward independent row and column selections", () => {
    const options = [
        { id: "distance", axis },
        {
            id: "index",
            axis: { ...axis, label: "Index", unit: "pixel" as const }
        }
    ];
    const wrapper = mount(ImageAxes, {
        props: {
            axes: { row: axis, column: axis },
            options: { row: options, column: options },
            selection: { row: "distance", column: "index" },
            width: 10,
            height: 10,
            rect: { left: 20, top: 10, width: 300, height: 300 }
        },
        global: { stubs: { AxisChoiceButton: true } }
    });
    try {
        const choices = wrapper.findAllComponents({ name: "AxisChoiceButton" });
        choices[0]!.vm.$emit("select", "index");
        choices[1]!.vm.$emit("select", "distance");
        expect(wrapper.emitted("select")).toEqual([
            [{ dimension: "row", id: "index" }],
            [{ dimension: "column", id: "distance" }]
        ]);
    } finally {
        wrapper.unmount();
    }
});
