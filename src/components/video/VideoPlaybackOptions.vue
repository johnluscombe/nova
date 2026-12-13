<template>
    <div class="playback-options" :class="{ compact }">
        <div class="video-options">
            <PlaybackSpeedButton
                :speed="speed ?? 1"
                :disabled="disabled"
                @update="$emit('speed', $event)" />
            <q-btn
                flat
                dense
                round
                icon="repeat"
                aria-label="Loop"
                title="Loop"
                :aria-pressed="!!loop"
                :color="loop ? 'primary' : undefined"
                :disable="disabled"
                @click="$emit('loop', !loop)" />
            <q-btn
                flat
                dense
                round
                icon="fullscreen"
                aria-label="Fullscreen video"
                @click="$emit('fullscreen')" />
        </div>
    </div>
</template>

<script setup lang="ts">
import PlaybackSpeedButton from "./PlaybackSpeedButton.vue";

/** Secondary player controls shared by the toolbar and its narrow-window menu. */
defineProps<{
    speed: number;
    loop: boolean;
    disabled: boolean;
    compact?: boolean;
}>();

defineEmits<{
    speed: [value: number];
    loop: [value: boolean];
    fullscreen: [];
}>();
</script>

<style scoped>
.playback-options {
    flex: 0 0 auto;
    color: var(--nova-text);
    background: var(--nova-surface);
}

.video-options {
    display: flex;
    align-items: center;
    gap: 4px;
}

.compact {
    padding: 12px;
}
</style>
