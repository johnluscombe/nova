<template>
    <q-dialog
        :model-value="true"
        @update:model-value="!$event && $emit('close')">
        <q-card class="nova-dialog-card named-polygons-dialog">
            <q-card-section class="row items-center">
                <strong>Polygons · {{ widget.image.name }}</strong>
                <q-space />
                <q-btn
                    flat
                    dense
                    round
                    icon="close"
                    aria-label="Close polygons"
                    @click="$emit('close')" />
            </q-card-section>
            <q-card-section class="nova-dialog-body polygon-list">
                <p>
                    Closed polygons are saved with this image in the workspace.
                    Select a region to use it for statistics.
                </p>
                <p v-if="error" role="alert" class="text-negative">
                    {{ error }}
                </p>
                <p v-if="!widget.polygons?.length">
                    No saved polygons. Use Polygon in the Analysis group to draw
                    one.
                </p>
                <div
                    v-for="polygon in widget.polygons"
                    :key="polygon.id"
                    class="named-polygon-row">
                    <q-input
                        :model-value="drafts[polygon.id] ?? polygon.name"
                        :aria-label="`Polygon name: ${polygon.name}`"
                        dense
                        outlined
                        :maxlength="MAX_POLYGON_NAME_LENGTH"
                        @update:model-value="
                            drafts[polygon.id] = String($event ?? '')
                        " />
                    <q-btn
                        flat
                        dense
                        icon="check"
                        :aria-label="`Rename ${polygon.name}`"
                        @click="
                            $emit(
                                'rename',
                                polygon.id,
                                drafts[polygon.id] ?? polygon.name
                            )
                        " />
                    <q-btn
                        flat
                        dense
                        no-caps
                        :label="
                            widget.activePolygonId === polygon.id
                                ? 'Selected'
                                : 'Select'
                        "
                        :aria-label="`Select ${polygon.name}`"
                        :aria-pressed="widget.activePolygonId === polygon.id"
                        @click="$emit('select', polygon.id)" />
                    <q-btn
                        flat
                        dense
                        round
                        icon="delete_outline"
                        :aria-label="`Delete ${polygon.name}`"
                        @click="$emit('remove', polygon.id)" />
                </div>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn flat no-caps label="Done" @click="$emit('close')" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { reactive } from "vue";
import { MAX_POLYGON_NAME_LENGTH } from "@/constants/polygons";
import type { ImageWindow } from "@/types/image-window";

/** Select, rename, and delete the active image's persistent polygon regions. */
defineProps<{ widget: ImageWindow; error: string }>();

defineEmits<{
    close: [];
    select: [id: string];
    rename: [id: string, name: string];
    remove: [id: string];
}>();

const drafts = reactive<Record<string, string>>({});
</script>

<style scoped>
.named-polygons-dialog {
    width: 640px;
    max-width: 94vw;
    color: var(--nova-text);
    background: var(--nova-surface);
}

.polygon-list {
    overflow: auto;
}

.named-polygon-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-block: 8px;
}

.named-polygon-row :deep(.q-field) {
    flex: 1;
    min-width: 80px;
}
</style>
