<template>
    <q-btn
        flat
        dense
        round
        icon="speed"
        title="Playback speed"
        aria-label="Playback speed"
        :disable="disabled">
        <q-menu>
            <div class="playback-speed-menu q-pa-md">
                <div class="row justify-between">
                    <strong>Playback speed</strong>
                    <span>{{ speed }}×</span>
                </div>
                <q-slider
                    :model-value="speed"
                    :min="0.25"
                    :max="2"
                    :step="0.05"
                    label
                    :label-value="`${speed}×`"
                    aria-label="Playback speed slider"
                    @update:model-value="
                        value => value !== null && $emit('update', value)
                    " />
                <div class="row justify-between">
                    <span>0.25×</span>
                    <span>2×</span>
                </div>
                <q-btn
                    flat
                    dense
                    no-caps
                    label="Normal (1×)"
                    @click="$emit('update', 1)" />
            </div>
        </q-menu>
    </q-btn>
</template>

<script setup lang="ts">
defineProps<{ speed: number; disabled: boolean }>();

defineEmits<{ update: [speed: number] }>();
</script>

<style scoped>
.playback-speed-menu {
    width: 260px;
    color: var(--nova-text);
    background: var(--nova-surface);
}
</style>
