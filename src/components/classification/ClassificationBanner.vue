<template>
    <div
        v-if="marking"
        class="classification-banner"
        :style="{
            backgroundColor: marking.background,
            color: marking.foreground
        }"
        :aria-label="`${scope} classification: ${label}`">
        {{ label }}
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { ClassificationMarking } from "@/types/classification";
import { expandClassificationLabel } from "@/utils/classification";

/** Plain-text classification marking used at both boundaries of an application or product. */
const props = defineProps<{
    marking: ClassificationMarking | null;
    scope: string;
}>();

const label = computed(() =>
    expandClassificationLabel(props.marking?.label ?? "")
);
</script>

<style scoped>
.classification-banner {
    flex-shrink: 0;
    min-height: 24px;
    padding: 3px 12px;
    text-align: center;
    font-size: 12px;
    font-weight: 700;
    line-height: 18px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    user-select: text;
}
</style>
