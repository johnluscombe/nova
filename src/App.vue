<template>
    <router-view />
</template>

<script setup lang="ts">
import { watch } from "vue";
import { useQuasar } from "quasar";
import { activeTheme } from "@/composables/useTheme";
import { appColors, activeAppColor } from "@/composables/useAppColor";

const quasar = useQuasar();

watch(
    activeAppColor,
    value => {
        const color = appColors.find(item => item.value === value)!;

        for (const [property, setting] of Object.entries({
            "--q-primary": color.primary,
            "--nova-color-title": color.title,
            "--nova-color-dark-title": color.darkTitle,
            "--nova-color-dark-text": color.darkText,
            "--nova-color-tint": color.tint,
            "--nova-color-dark-tint": color.darkTint
        })) {
            document.body.style.setProperty(property, setting);
        }
    },
    { immediate: true }
);

watch(
    activeTheme,
    theme => quasar.dark.set(theme === "system" ? "auto" : theme === "dark"),
    { immediate: true }
);
</script>
