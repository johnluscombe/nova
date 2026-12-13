// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import AxisChoiceButton from "../../../src/components/image/AxisChoiceButton.vue";

const pixel = { label: "Index", unit: "pixel" as const, origin: 0, spacing: 1 };
const time = {
    label: "Elapsed time",
    unit: "s" as const,
    origin: 0,
    spacing: 0.1
};

test.each(["row", "column"] as const)(
    "%s coordinate menus preserve selection and recover from an obsolete choice",
    async dimension => {
        const wrapper = mount(AxisChoiceButton, {
            props: {
                dimension,
                label: "Coordinates",
                axis: time,
                options: [
                    { id: "index", axis: pixel },
                    { id: "time", axis: time }
                ]
            },
            global: {
                stubs: {
                    QMenu: { template: "<div><slot /></div>" },
                    QList: { template: "<div><slot /></div>" },
                    QItem: { template: "<button><slot /></button>" },
                    QItemSection: { template: "<span><slot /></span>" },
                    QIcon: true
                },
                directives: { "close-popup": {} }
            }
        });
        const items = () => wrapper.findAll('[role="menuitemradio"]');
        expect(
            wrapper.get("button.axis-choice").attributes("aria-label")
        ).toContain(dimension === "row" ? "Y" : "X");
        expect(items().map(item => item.attributes("aria-checked"))).toEqual([
            "false",
            "true"
        ]);
        expect(items()[0]!.attributes("title")).toBe(
            "Zero-based source indices"
        );
        await wrapper.setProps({ selection: "index" } as Partial<
            InstanceType<typeof AxisChoiceButton>["$props"]
        >);
        expect(items().map(item => item.attributes("aria-checked"))).toEqual([
            "true",
            "false"
        ]);
        await items()[1]!.trigger("click");
        expect(wrapper.emitted("select")).toEqual([["time"]]);
        await wrapper.setProps({ selection: "deleted" } as Partial<
            InstanceType<typeof AxisChoiceButton>["$props"]
        >);
        expect(items()[1]!.attributes("aria-checked")).toBe("true");
        wrapper.unmount();
    }
);
