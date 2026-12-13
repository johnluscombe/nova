import { mount } from "@vue/test-utils";
// @vitest-environment jsdom
import { expect, test } from "vitest";
import AboutDialog from "../../../src/components/application/AboutDialog.vue";
import ColorScaleDialog from "../../../src/components/image/ColorScaleDialog.vue";

const container = { template: "<div><slot /></div>" };
const stubs = {
    QDialog: {
        name: "QDialog",
        props: ["modelValue"],
        emits: ["update:modelValue"],
        template: '<div v-if="modelValue"><slot /></div>'
    },
    QCard: container,
    QCardSection: container,
    QCardActions: container,
    QForm: {
        emits: ["submit"],
        template:
            "<form @submit.prevent=\"$emit('submit', $event)\"><slot /></form>"
    },
    QInput: {
        props: ["label", "modelValue"],
        emits: ["update:modelValue"],
        template:
            '<input :aria-label="label" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
    },
    QSelect: {
        props: ["modelValue", "options", "label"],
        emits: ["update:modelValue"],
        template:
            '<select :aria-label="label" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :key="option">{{ option }}</option></select>'
    },
    QBtn: {
        props: ["label", "disable", "type"],
        emits: ["click"],
        template:
            '<button :disabled="disable" :type="type || \'button\'" @click="$emit(\'click\')">{{ label }}</button>'
    }
};

test("color editor validates limits and edits native color inputs, presets, and interior stops", async () => {
    const wrapper = mount(ColorScaleDialog, {
        props: { open: true, scale: undefined, sourceValues: false },
        global: { stubs }
    });
    const click = async (label: string) =>
        wrapper
            .findAll("button")
            .find(button => button.text() === label)!
            .trigger("click");
    try {
        await wrapper.get('select[aria-label="Palette"]').setValue("Viridis");
        expect(wrapper.findAll('input[type="color"]')).toHaveLength(5);
        await wrapper.get('input[type="color"]').setValue("#112233");
        await wrapper
            .get('input[aria-label="Maximum color"]')
            .setValue("#123456");
        expect(wrapper.get('input[type="color"]').element).toHaveProperty(
            "value",
            "#123456"
        );
        await click("Add Color");
        expect(wrapper.findAll('input[type="color"]')).toHaveLength(6);
        await wrapper
            .get('[aria-label="Remove maximum color"]')
            .trigger("click");
        expect(wrapper.findAll('input[type="color"]')).toHaveLength(5);
        await wrapper.get('[aria-label="Minimum"]').setValue("20");
        await wrapper.get('[aria-label="Maximum"]').setValue("10");
        await wrapper.get("form").trigger("submit");
        expect(wrapper.find('[role="alert"]').exists()).toBe(true);
        await wrapper.get('[aria-label="Minimum"]').setValue("");
        await wrapper.get('[aria-label="Maximum"]').setValue("");
        await wrapper.get("form").trigger("submit");
        expect(wrapper.emitted("apply")?.[0]?.[0]).toMatchObject({
            minimum: null,
            maximum: null
        });
        await click("Reset");
        expect(wrapper.emitted("apply")?.at(-1)).toEqual([undefined]);
        await click("Cancel");
        expect(wrapper.emitted("cancel")).toHaveLength(1);
        wrapper
            .getComponent({ name: "QDialog" })
            .vm.$emit("update:modelValue", false);
        expect(wrapper.emitted("cancel")).toHaveLength(2);
    } finally {
        wrapper.unmount();
    }
});

test("About displays application identity and closes through its model", async () => {
    const wrapper = mount(AboutDialog, {
        props: { modelValue: true },
        global: { stubs }
    });
    try {
        expect(wrapper.text()).toContain("Nova Imagery");
        expect(wrapper.text()).toContain("Version");
        expect(wrapper.get("img").attributes("src")).toContain("nova-128.png");
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
    } finally {
        wrapper.unmount();
    }
});
