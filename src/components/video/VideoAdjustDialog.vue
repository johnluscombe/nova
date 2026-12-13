<template>
    <q-dialog :model-value="true" @hide="$emit('close')">
        <q-card class="nova-dialog-card video-adjust-card">
            <q-card-section>
                <strong>Adjust video display</strong>
            </q-card-section>
            <div class="nova-dialog-body">
                <q-card-section class="video-adjust-preview">
                    <img
                        :src="preview"
                        alt="Video adjustment preview"
                        :style="{
                            filter: videoFilter(value),
                            transform: `rotate(${value.rotation}deg) scale(${value.flipX ? -1 : 1}, ${value.flipY ? -1 : 1})`
                        }" />
                </q-card-section>
                <q-card-section>
                    <template v-for="control in controls" :key="control.key">
                        <label>
                            {{ control.label }}: {{ value[control.key] }}%
                        </label>
                        <q-slider
                            v-model="value[control.key]"
                            :min="0"
                            :max="control.max"
                            :aria-label="`Video ${control.label.toLowerCase()}`"
                            label />
                    </template>
                    <q-select
                        v-model="value.effect"
                        :options="['none', 'grayscale', 'sepia', 'invert']"
                        label="Video effect"
                        outlined
                        dense />
                    <p>
                        Display adjustments affect playback and captured frames.
                        Export keeps the original video bytes.
                    </p>
                </q-card-section>
            </div>
            <q-card-actions align="right">
                <q-btn
                    flat
                    no-caps
                    label="Reset"
                    @click="value = defaultVideoAppearance()" />
                <q-btn flat no-caps label="Cancel" @click="$emit('close')" />
                <q-btn
                    color="primary"
                    no-caps
                    label="Apply"
                    @click="$emit('apply', { ...value })" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>
<script setup lang="ts">
import { ref } from "vue";
import {
    defaultVideoAppearance,
    videoFilter,
    type VideoAppearance
} from "@/types/video-view";

const props = defineProps<{ appearance: VideoAppearance; preview: string }>();

defineEmits<{ close: []; apply: [value: VideoAppearance] }>();

const value = ref({ ...props.appearance });

const controls = [
    { key: "brightness", label: "Brightness", max: 200 },
    { key: "contrast", label: "Contrast", max: 200 },
    { key: "saturation", label: "Saturation", max: 200 },
    { key: "opacity", label: "Opacity", max: 100 }
] as const;
</script>
<style scoped>
.video-adjust-card {
    width: 420px;
    max-width: 95vw;
}

.video-adjust-preview {
    height: 240px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: #15171b;
}

img {
    max-width: 220px;
    max-height: 220px;
}

p {
    font-size: 12px;
    margin-top: 12px;
}
</style>
