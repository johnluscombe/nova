// @vitest-environment jsdom
import { test, expect } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import SettingsDialog from "../../src/components/application/SettingsDialog.vue";

test("scientific settings are unavailable when the plugin has not loaded", async () => {
    const wrapper = mount(SettingsDialog, {
        props: {
            modelValue: true,
            pluginStatus: { directory: "/plugins", plugins: [], errors: [] }
        },
        global: {
            stubs: {
                QDialog: { template: "<div><slot /></div>" },
                QCard: { template: "<div><slot /></div>" },
                QTabs: { template: "<div><slot /></div>" },
                QTab: {
                    props: ["label"],
                    template: '<button role="tab">{{ label }}</button>'
                },
                QCardSection: { template: "<div><slot /></div>" },
                QCardActions: { template: "<div><slot /></div>" },
                QSelect: true,
                QBtn: true,
                QIcon: true,
                QSeparator: true
            }
        }
    });

    try {
        expect(wrapper.findAll('[role="tab"]').map(tab => tab.text())).toEqual([
            "General"
        ]);
        expect(wrapper.text()).not.toContain("CPHD image formation");
        expect(wrapper.text()).not.toContain("SICD to SIDD");
    } finally {
        wrapper.unmount();
    }
});

test("settings reveal invalid scientific fields and fall back to General when the plugin unloads", async () => {
    const field = {
        name: "SettingsField",
        props: ["label", "modelValue"],
        emits: ["update:modelValue"],
        template: "<div />"
    };
    const container = { template: "<div><slot /></div>" };
    const wrapper = mount(SettingsDialog, {
        props: {
            modelValue: true,
            pluginStatus: {
                directory: "/plugins",
                plugins: [
                    {
                        apiVersion: 1,
                        id: "nova.sicd",
                        imageTab: "SICD",
                        name: "Scientific Imagery",
                        main: "index.ts",
                        extensions: ["sicd"]
                    }
                ],
                errors: []
            }
        },
        global: {
            stubs: {
                QDialog: container,
                QCard: container,
                QCardSection: container,
                QCardActions: container,
                QTabs: {
                    ...container,
                    name: "SettingsTabs",
                    props: ["modelValue"],
                    emits: ["update:modelValue"]
                },
                QTab: true,
                QInput: field,
                QSelect: field,
                QIcon: true,
                QSeparator: true,
                QBtn: {
                    props: ["label"],
                    template: "<button>{{ label }}</button>"
                }
            }
        }
    });
    try {
        await flushPromises();
        // Async plugin loading may take another event-loop turn on Windows.
        await import("../../src-electron/electron-assets/scientific/components/SettingsPanel.vue");
        await flushPromises();
        const fields = () =>
            wrapper.findAllComponents({ name: "SettingsField" });
        fields()
            .find(control => control.props("label") === "Default height (px)")!
            .vm.$emit("update:modelValue", 600);
        const aperture = fields().find(
            control => control.props("label") === "Maximum aperture vectors"
        )!;
        aperture.vm.$emit("update:modelValue", 1);
        await wrapper.vm.$nextTick();
        await wrapper
            .findAll("button")
            .find(button => button.text() === "Save")!
            .trigger("click");
        expect(wrapper.find('[role="alert"]').exists()).toBe(true);
        expect(
            wrapper.getComponent({ name: "SettingsTabs" }).props("modelValue")
        ).toBe("scientific-imagery");
        await wrapper.setProps({
            pluginStatus: { directory: "/plugins", plugins: [], errors: [] }
        } as Record<string, unknown>);
        expect(
            wrapper.getComponent({ name: "SettingsTabs" }).props("modelValue")
        ).toBe("general");
        expect(wrapper.find('[aria-label="Scientific Imagery"]').exists()).toBe(
            false
        );
    } finally {
        wrapper.unmount();
    }
});
