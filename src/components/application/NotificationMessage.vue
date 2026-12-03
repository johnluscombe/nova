<template>
    <div class="notification-message" :class="{ 'is-traceback': isTraceback }">
        {{ text }}
    </div>
</template>

<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ text: string }>();

/** Recognize Python tracebacks and JavaScript stack frames without changing their text. */
const isTraceback = computed(() =>
    /Traceback \(most recent call last\):|^\s*File ["'][^"'\r\n]+["'], line \d+|^\s+at .+(?:\(.+:\d+:\d+\)|:\d+:\d+)\s*$/m.test(
        props.text
    )
);
</script>

<style scoped>
.notification-message {
    min-width: 0;
    text-align: left;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 4;
}

.is-traceback {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    line-height: 1.5;
}
</style>
