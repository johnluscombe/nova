// @vitest-environment jsdom
import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ImportAxisFields from "../../../src/components/data-import/ImportAxisFields.vue";
import { defaultImportConfiguration } from "../../../src/types/data-import";
import { formStubs } from "../support/form-stubs";

test.each(["row", "column"] as const)(
    "%s coordinates update only their own axis",
    async axis => {
        const config = defaultImportConfiguration("/data/source.npy");
        const other = axis === "row" ? "column" : "row";
        const before = JSON.parse(JSON.stringify(config));
        const caption = axis === "row" ? "Row" : "Column";
        const wrapper = mount(ImportAxisFields, {
            props: {
                modelValue: config,
                axis,
                busy: false,
                coordinates: [{ label: "positions", value: "positions" }]
            },
            global: { stubs: formStubs }
        });
        try {
            await wrapper
                .get(`input[aria-label="${caption} label"]`)
                .setValue("Distance");
            await wrapper
                .get(`select[aria-label="${caption} units"]`)
                .setValue("m");
            await wrapper
                .get(`input[aria-label="${caption} origin"]`)
                .setValue("-120");
            await wrapper
                .get(`input[aria-label="${caption} spacing"]`)
                .setValue("0.5");
            await wrapper
                .get(`select[aria-label="${caption} coordinate array"]`)
                .setValue("positions");
            expect(config[`${axis}Label`]).toBe("Distance");
            expect(config[`${axis}Unit`]).toBe("m");
            expect(config[`${axis}Origin`]).toBe(-120);
            expect(config[`${axis}Spacing`]).toBe(0.5);
            expect(config[`${axis}Coordinates`]).toBe("positions");
            for (const suffix of [
                "Label",
                "Unit",
                "Origin",
                "Spacing",
                "Coordinates"
            ] as const) {
                expect(config[`${other}${suffix}`]).toEqual(
                    before[`${other}${suffix}`]
                );
            }
            const select = wrapper
                .findAllComponents({ name: "QSelect" })
                .find(
                    field =>
                        field.props("label") === `${caption} coordinate array`
                )!;
            select.vm.$emit("update:modelValue", null);
            await wrapper.vm.$nextTick();
            expect(config[`${axis}Coordinates`]).toBe("");
            await wrapper.setProps({ busy: true, coordinates: [] } as Partial<
                InstanceType<typeof ImportAxisFields>["$props"]
            >);
            expect(
                wrapper
                    .find(`select[aria-label="${caption} coordinate array"]`)
                    .exists()
            ).toBe(false);
            expect(
                wrapper
                    .get(`input[aria-label="${caption} label"]`)
                    .attributes("disabled")
            ).toBeDefined();
        } finally {
            wrapper.unmount();
        }
    }
);
