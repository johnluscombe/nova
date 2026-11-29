// @vitest-environment jsdom
import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import Panel from "../../../src-electron/electron-assets/scientific/components/SettingsPanel.vue";
import {
    formationSettings,
    siddSettings,
    defaultFormationSettings,
    defaultSiddSettings,
    saveFormationSettings,
    saveSiddSettings
} from "../../../src-electron/electron-assets/scientific/composables/useProcessingSettings.ts";

test("scientific controls save every processing option and reset drafts without persisting", async () => {
    const originalFormation = { ...formationSettings.value };
    const originalSidd = { ...siddSettings.value };
    const field = {
        name: "ScientificField",
        props: ["label", "modelValue"],
        emits: ["update:modelValue"],
        template: "<div />"
    };
    const wrapper = mount(Panel, {
        global: {
            stubs: {
                QCardSection: { template: "<div><slot /></div>" },
                QSelect: field,
                QInput: field
            }
        }
    });
    const api = wrapper.vm as unknown as {
        save(): void;
        reset(): void;
        validate(): void;
    };
    async function change(label: string, value: unknown) {
        wrapper
            .findAllComponents({ name: "ScientificField" })
            .find(control => control.props("label") === label)!
            .vm.$emit("update:modelValue", value);
        await wrapper.vm.$nextTick();
    }
    try {
        for (const [label, value] of Object.entries({
            Algorithm: "backprojection",
            "Output size (square pixels)": 128,
            "Pixel spacing (m)": 0.5,
            "Maximum aperture vectors": 64,
            Window: "uniform",
            "SIDD version": 2,
            "SIDD bit depth": 16,
            "SIDD contrast": "linear",
            "SIDD interpolation": "bilinear",
            "SIDD pixel spacing (m)": 2
        })) {
            await change(label, value);
        }
        api.validate();
        api.save();
        expect(formationSettings.value).toEqual({
            algorithm: "backprojection",
            imageSize: 128,
            pixelSpacing: 0.5,
            maxVectors: 64,
            window: "uniform"
        });
        expect(siddSettings.value).toEqual({
            version: 2,
            bitDepth: 16,
            contrast: "linear",
            interpolation: "bilinear",
            pixelSpacing: 2
        });
        api.reset();
        expect(formationSettings.value.imageSize).toBe(128);
        api.save();
        expect(formationSettings.value).toEqual(defaultFormationSettings);
        expect(siddSettings.value).toEqual(defaultSiddSettings);
        await change("Maximum aperture vectors", 1);
        expect(() => api.save()).toThrow();
        expect(formationSettings.value).toEqual(defaultFormationSettings);
    } finally {
        wrapper.unmount();
        saveFormationSettings(originalFormation);
        saveSiddSettings(originalSidd);
    }
});
