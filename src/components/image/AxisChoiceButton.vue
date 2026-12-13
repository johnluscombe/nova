<template>
    <button
        type="button"
        class="axis-choice"
        :aria-label="`Choose ${dimension === 'row' ? 'Y' : 'X'} axis coordinates`"
        @pointerdown.stop>
        {{ label }}
        <span aria-hidden="true">▾</span>
        <q-menu
            :anchor="dimension === 'row' ? 'center right' : 'bottom middle'"
            :self="dimension === 'row' ? 'center left' : 'top middle'"
            max-height="75vh"
            style="writing-mode: horizontal-tb">
            <q-list
                role="menu"
                :aria-label="`${dimension === 'row' ? 'Y' : 'X'} axis coordinates`"
                dense>
                <q-item
                    v-for="option in options"
                    :key="option.id"
                    clickable
                    v-close-popup
                    role="menuitemradio"
                    :active="isSelected(option)"
                    :aria-checked="isSelected(option)"
                    :title="
                        option.axis.unit === 'pixel'
                            ? 'Zero-based source indices'
                            : undefined
                    "
                    @click="emit('select', option.id)">
                    <q-item-section side class="choice-indicator">
                        <q-icon
                            v-if="isSelected(option)"
                            name="check"
                            size="16px"
                            aria-hidden="true" />
                    </q-item-section>
                    <q-item-section>
                        {{ option.axis.label }} ({{ option.axis.unit }})
                    </q-item-section>
                </q-item>
            </q-list>
        </q-menu>
    </button>
</template>

<script setup lang="ts">
import type { AxisOption, ImageAxis } from "@nova/plugin-sdk";

const props = defineProps<{
    label: string;

    axis: ImageAxis;

    options: AxisOption[];

    selection?: string | undefined;

    dimension: "row" | "column";
}>();

const emit = defineEmits<{ select: [id: string] }>();

/**
 * Match the persisted choice or the decoder's current default coordinate.
 *
 * @param option - Option used by is selected.
 * @returns Match the persisted choice or the decoder's current default
 * coordinate.
 */
function isSelected(option: AxisOption) {
    let selected;

    if (props.options.some(item => item.id === props.selection)) {
        selected = props.selection;
    } else {
        selected = undefined;
    }
    if (selected) {
        return selected === option.id;
    }
    return (
        option.axis.label === props.axis.label &&
        option.axis.unit === props.axis.unit
    );
}
</script>

<style scoped>
.choice-indicator {
    min-width: 28px;
}

.axis-choice {
    border: 0;
    padding: 2px 4px;
    background: transparent;
    color: inherit;
    font: 10px sans-serif;
    cursor: pointer;
    pointer-events: auto;
}

.axis-choice:hover,
.axis-choice:focus-visible {
    background: rgba(130, 170, 210, 0.2);
    outline: 1px solid currentColor;
    border-radius: 3px;
}

.axis-choice span {
    margin-left: 3px;
}
</style>
