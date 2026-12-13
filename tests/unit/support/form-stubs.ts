import { defineComponent } from "vue";

/** Render ordinary slots while keeping dialog visibility controlled by its model. */
const container = defineComponent({ template: "<div><slot /></div>" });
const QDialog = defineComponent({
    props: ["modelValue"],
    template: '<div v-if="modelValue"><slot /></div>'
});

/** Exercise v-model through native inputs instead of exposing component internals. */
const QInput = defineComponent({
    name: "QInput",
    props: ["label", "modelValue", "disable", "type"],
    emits: ["update:modelValue"],
    template: `<input :aria-label="label" :value="modelValue" :disabled="disable" :type="type || 'text'" @input="$emit('update:modelValue', type === 'number' ? Number($event.target.value) : $event.target.value)" />`
});
const QSelect = defineComponent({
    name: "QSelect",
    props: ["label", "modelValue", "disable", "options"],
    emits: ["update:modelValue", "filter"],
    template: `<select :aria-label="label" :value="modelValue" :disabled="disable" @change="$emit('update:modelValue', typeof modelValue === 'number' ? Number($event.target.value) : $event.target.value)"><option value=""></option><option v-for="option in options" :value="typeof option === 'object' ? option.value : option" :disabled="option.disable">{{ typeof option === 'object' ? option.label : option }}</option></select>`
});
const QBtn = defineComponent({
    props: ["label", "disable", "loading"],
    emits: ["click"],
    template: `<button :disabled="disable || loading" @click="$emit('click')">{{ label }}<slot /></button>`
});

export const formStubs = {
    QDialog,
    QInput,
    QSelect,
    QBtn,
    QCard: container,
    QCardSection: container,
    QCardActions: container,
    QBanner: container,
    QSpinner: true
};
