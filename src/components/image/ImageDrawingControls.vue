<template>
    <div class="drawing-controls">
        <q-select
            v-model="settings.shape"
            :options="shapes"
            emit-value
            map-options
            outlined
            dense
            label="Drawing shape" />
        <p>Drag on the preview to draw. Colors and width apply to new marks.</p>
        <q-input
            v-model.number="settings.width"
            type="number"
            :min="1"
            :max="MAX_BRUSH_WIDTH_PX"
            outlined
            dense
            label="Stroke width (source pixels)" />
        <q-checkbox
            v-if="closedShape"
            v-model="settings.outline"
            label="Shape outline" />
        <label v-if="!closedShape || settings.outline">
            Outline color
            <input
                v-model="settings.outlineColor"
                type="color"
                aria-label="Outline color" />
        </label>
        <q-checkbox
            v-if="closedShape"
            v-model="settings.fill"
            label="Shape fill" />
        <label v-if="closedShape && settings.fill">
            Fill color
            <input
                v-model="settings.fillColor"
                type="color"
                aria-label="Fill color" />
        </label>
        <p v-if="closedShape && !settings.fill && !settings.outline">
            Enable fill or outline to draw a visible shape.
        </p>
        <q-btn
            flat
            no-caps
            label="Undo Drawing"
            :disable="!count"
            @click="$emit('undo')" />
        <q-btn
            flat
            no-caps
            label="Clear Drawing"
            :disable="!count"
            @click="$emit('clear')" />
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { MAX_BRUSH_WIDTH_PX } from "@/constants/image-editing";
import type { DrawingSettings } from "@/types/image-drawing";

const settings = defineModel<DrawingSettings>({ required: true });

defineProps<{ count: number }>();

defineEmits<{ undo: []; clear: [] }>();

const shapes = [
    { label: "Freehand", value: "brush" },
    { label: "Line", value: "line" },
    { label: "Rectangle", value: "rectangle" },
    { label: "Ellipse", value: "ellipse" }
];

const closedShape = computed(() =>
    ["rectangle", "ellipse"].includes(settings.value.shape)
);
</script>

<style scoped>
.drawing-controls {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

p {
    font-size: 12px;
    margin: 0;
}

label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
</style>
