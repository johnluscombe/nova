<template>
    <router-view />
</template>

<script setup lang="ts">
import { useQuasar } from "quasar";
import { watch } from "vue";
import { activeTheme } from "@/composables/useTheme";

const quasar = useQuasar();

watch(
    activeTheme,
    theme => quasar.dark.set(theme === "system" ? "auto" : theme === "dark"),
    { immediate: true }
);
</script>
