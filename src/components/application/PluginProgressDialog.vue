<template>
    <q-dialog :model-value="!!progress" persistent>
        <q-card
            v-if="progress"
            class="nova-dialog-card"
            role="dialog"
            aria-label="Processing progress"
            style="width: 460px; max-width: 90vw">
            <q-card-section class="text-h6">
                {{ progress.title }}
            </q-card-section>
            <q-card-section class="nova-dialog-body">
                <p role="status">
                    {{ cancelling ? "Cancelling…" : progress.message }}
                </p>
                <q-linear-progress
                    :value="progress.percent / 100"
                    aria-label="Overall processing progress"
                    :aria-valuenow="progress.percent" />
                <div class="text-right q-mt-sm">
                    {{ Math.floor(progress.percent) }}%
                </div>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn
                    flat
                    label="Cancel"
                    :disable="cancelling || progress.percent >= 95"
                    @click="$emit('cancel')" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import type { PluginActionProgress } from "@nova/plugin-sdk";

defineProps<{
    progress: (PluginActionProgress & { title: string }) | null;
    cancelling: boolean;
}>();

defineEmits<{ cancel: [] }>();
</script>
