<template>
    <div
        class="editor-preview-toolbar"
        role="group"
        aria-label="Preview zoom controls">
        <q-btn
            flat
            dense
            round
            icon="zoom_in"
            aria-label="Zoom in preview"
            :disable="disabled || zoom >= 64"
            @click="$emit('zoom', zoom * 1.25)" />
        <q-btn
            flat
            dense
            round
            icon="zoom_out"
            aria-label="Zoom out preview"
            :disable="disabled || zoom <= 1"
            @click="$emit('zoom', zoom / 1.25)" />
        <q-btn
            flat
            dense
            no-caps
            label="Fit"
            aria-label="Fit preview"
            :disable="disabled"
            @click="$emit('fit')" />
        <q-btn
            flat
            dense
            no-caps
            label="Actual Size"
            :disable="disabled"
            @click="$emit('actualSize')" />
        <q-btn
            flat
            dense
            round
            icon="pan_tool"
            aria-label="Pan preview"
            :aria-pressed="pan"
            :color="pan ? 'primary' : undefined"
            :disable="disabled || zoom <= 1"
            @click="$emit('togglePan')" />
        <span aria-label="Preview zoom level" title="Zoom relative to fit">
            {{ Number((zoom * 100).toFixed(1)) }}%
        </span>
    </div>
</template>
<script setup lang="ts">
defineProps<{ zoom: number; disabled: boolean; pan: boolean }>();
defineEmits<{
    zoom: [value: number];
    fit: [];
    actualSize: [];
    togglePan: [];
}>();
</script>
<style scoped>
.editor-preview-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    color: var(--nova-text);
}

span {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}
</style>
