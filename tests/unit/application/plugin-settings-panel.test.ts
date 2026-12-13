// @vitest-environment jsdom
import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { PluginSettingField } from "@nova/plugin-sdk";
import PluginSettingsPanel from "../../../src/components/application/PluginSettingsPanel.vue";

const fields: PluginSettingField[] = [
    { key: "enabled", label: "Enabled", type: "boolean", default: false },
    {
        key: "method",
        label: "Method",
        type: "select",
        default: "fast",
        options: [{ label: "Fast", value: "fast" }]
    },
    {
        key: "size",
        label: "Size",
        type: "number",
        default: 64,
        integer: true,
        min: 1,
        max: 256
    },
    {
        key: "title",
        label: "Title",
        type: "text",
        default: "Result",
        description: "Output title"
    },
    { key: "source", label: "Source", type: "file", default: "" },
    { key: "output", label: "Output", type: "directory", default: "" }
];
const modelValue = Object.fromEntries(
    fields.map(field => [field.key, field.default])
);
const stubs = {
    QCardSection: { template: "<section><slot /></section>" },
    QToggle: {
        name: "QToggle",
        props: ["modelValue", "disable"],
        template: "<div />"
    },
    QSelect: {
        name: "QSelect",
        props: ["modelValue", "options", "disable"],
        template: "<div />"
    },
    QInput: {
        name: "QInput",
        props: ["modelValue", "step", "disable"],
        template: '<div><slot name="append" /></div>'
    },
    QBtn: {
        props: ["disable"],
        emits: ["click"],
        template: '<button :disabled="disable" @click="$emit(\'click\')" />'
    }
};

afterEach(() => vi.unstubAllGlobals());

test("settings fields preserve draft types and never mutate their incoming model", async () => {
    const wrapper = mount(PluginSettingsPanel, {
        props: {
            pluginId: "example.reader",
            tab: {
                id: "settings",
                label: "Settings",
                groups: [
                    {
                        id: "options",
                        label: "Options",
                        description: "Reader preferences",
                        fields
                    }
                ]
            },
            modelValue
        },
        global: { stubs }
    });
    try {
        expect(wrapper.text()).toContain("Reader preferences");
        expect(wrapper.text()).toContain("Output title");
        wrapper
            .findComponent({ name: "QToggle" })
            .vm.$emit("update:modelValue", true);
        wrapper
            .findComponent({ name: "QSelect" })
            .vm.$emit("update:modelValue", "fast");
        const inputs = wrapper.findAllComponents({ name: "QInput" });
        expect(inputs[0]!.props("step")).toBe(1);
        expect(inputs[1]!.props("step")).toBe("any");
        for (const [value, expected] of [
            ["", ""],
            [null, ""],
            ["128", 128]
        ] as const) {
            inputs[0]!.vm.$emit("update:modelValue", value);
            expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([
                { ...modelValue, size: expected }
            ]);
        }
        inputs[1]!.vm.$emit("update:modelValue", null);
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([
            { ...modelValue, title: "" }
        ]);
        inputs[1]!.vm.$emit("update:modelValue", "Updated");
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([
            { ...modelValue, title: "Updated" }
        ]);
        expect(modelValue.size).toBe(64);
        expect(modelValue.title).toBe("Result");
        await wrapper.setProps({
            modelValue: Object.fromEntries(
                Object.entries(modelValue).filter(([key]) => key !== "source")
            ),
            disabled: true
        } as Partial<InstanceType<typeof PluginSettingsPanel>["$props"]>);
        expect(
            wrapper
                .findAll("button")
                .every(button => button.attributes("disabled") !== undefined)
        ).toBe(true);
        expect(inputs[2]!.props("modelValue")).toBe("");
    } finally {
        wrapper.unmount();
    }
});

test("path browsing updates only selected paths and reports host errors", async () => {
    const browse = vi.fn();
    vi.stubGlobal("images", { browsePluginSetting: browse });
    const wrapper = mount(PluginSettingsPanel, {
        props: {
            pluginId: "example.reader",
            tab: {
                id: "settings",
                label: "Settings",
                groups: [
                    { id: "paths", label: "Paths", fields: fields.slice(-2) }
                ]
            },
            modelValue
        },
        global: { stubs }
    });
    try {
        const buttons = wrapper.findAll("button");
        let finish!: (value: string | null) => void;
        browse.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    finish = resolve;
                })
        );
        await buttons[0]!.trigger("click");
        expect(
            buttons.every(button => button.attributes("disabled") !== undefined)
        ).toBe(true);
        finish("/selected/source.bin");
        await flushPromises();
        expect(browse).toHaveBeenCalledWith("example.reader", "source");
        expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([
            { ...modelValue, source: "/selected/source.bin" }
        ]);
        browse.mockResolvedValueOnce(null);
        await buttons[1]!.trigger("click");
        await flushPromises();
        expect(wrapper.emitted("update:modelValue")).toHaveLength(1);
        for (const cause of [new Error("Access denied"), "unavailable"]) {
            browse.mockRejectedValueOnce(cause);
            await buttons[1]!.trigger("click");
            await flushPromises();
        }
        expect(wrapper.emitted("error")).toEqual([
            ["Access denied"],
            ["Unable to choose a path."]
        ]);
        expect(buttons[1]!.attributes("disabled")).toBeUndefined();
    } finally {
        wrapper.unmount();
    }
});
