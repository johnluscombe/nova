<template>
    <div class="ribbon-group" role="group" aria-labelledby="window-group-label">
        <div class="ribbon-actions">
            <q-btn
                flat
                stack
                no-caps
                icon="compare"
                label="Compare"
                :disable="busy || !canCompare"
                @click="$emit('compare')" />
            <q-btn
                flat
                stack
                no-caps
                icon="dashboard"
                label="Arrange"
                :disable="busy || !state?.hasWindows">
                <q-menu>
                    <q-list dense aria-label="Arrange windows">
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.hasVisible"
                            @click="$emit('arrange', 'tile')">
                            <q-item-section>Tile</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.canPair"
                            title="Place the active window and its linked partner, or another visible window, in equal halves"
                            @click="$emit('arrange', 'pair')">
                            <q-item-section>Side by Side</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.hasVisible"
                            @click="$emit('arrange', 'cascade')">
                            <q-item-section>Cascade</q-item-section>
                        </q-item>
                        <q-separator />
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.hasVisible"
                            @click="$emit('arrange', 'minimize-all')">
                            <q-item-section>Minimize All</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.hasMinimized"
                            @click="$emit('arrange', 'restore-all')">
                            <q-item-section>Restore All</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.canRestoreLayout"
                            @click="$emit('arrange', 'restore-layout')">
                            <q-item-section>
                                Restore Previous Layout
                            </q-item-section>
                        </q-item>
                    </q-list>
                </q-menu>
            </q-btn>
            <q-btn
                flat
                stack
                no-caps
                icon="splitscreen"
                label="Snap"
                :disable="busy || !state?.hasActive">
                <q-menu>
                    <q-list dense aria-label="Snap window">
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            @click="$emit('arrange', 'left')">
                            <q-item-section>Left Half</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            @click="$emit('arrange', 'right')">
                            <q-item-section>Right Half</q-item-section>
                        </q-item>
                        <q-separator />
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            @click="$emit('arrange', 'maximize')">
                            <q-item-section>Maximize</q-item-section>
                        </q-item>
                        <q-item
                            clickable
                            v-close-popup
                            role="menuitem"
                            :disable="!state?.canRestoreWindow"
                            @click="$emit('arrange', 'restore-window')">
                            <q-item-section>Restore Window</q-item-section>
                        </q-item>
                    </q-list>
                </q-menu>
            </q-btn>
        </div>
        <div id="window-group-label" class="ribbon-group-label">Window</div>
    </div>
</template>
<script setup lang="ts">
import type {
    WindowArrangement,
    WindowLayoutState
} from "@/types/window-layout";

defineProps<{
    state?: WindowLayoutState | undefined;
    busy: boolean;
    canCompare?: boolean;
}>();

defineEmits<{ arrange: [action: WindowArrangement]; compare: [] }>();
</script>
<style scoped>
.ribbon-actions {
    display: flex;
    min-height: 50px;
}

.ribbon-actions :deep(.q-btn) {
    min-width: 52px;
    padding: 4px 8px;
    font-size: 11px;
    line-height: 1.3;
    color: var(--nova-accent-text);
}

.ribbon-actions :deep(.q-btn .q-icon) {
    font-size: 22px;
}

.ribbon-group-label {
    text-align: center;
    font-size: 10px;
    color: var(--nova-muted);
    padding-top: 2px;
}
</style>
