import { computed, ref } from "vue";

export type Theme = "system" | "light" | "dark";
export const defaultTheme: Theme = "system";
const storageKey = "nova.settings.theme";

/** Accept only supported theme preferences, including values read from storage. */
export function validateTheme(value: unknown): Theme {
    if (value !== "system" && value !== "light" && value !== "dark") {
        throw new Error("Choose System, Light, or Dark for the theme.");
    }

    return value;
}

/** Restore the saved preference, falling back to the operating system theme. */
function loadTheme(): Theme {
    try {
        return validateTheme(localStorage.getItem(storageKey) ?? defaultTheme);
    } catch {
        return defaultTheme;
    }
}

export const selectedTheme = ref<Theme>(loadTheme());
export const previewTheme = ref<Theme | null>(null);
export const activeTheme = computed(
    () => previewTheme.value ?? selectedTheme.value
);

/** Persist before publishing so storage failures leave the current theme intact. */
export function saveTheme(value: Theme): void {
    const theme = validateTheme(value);

    localStorage.setItem(storageKey, theme);
    selectedTheme.value = theme;
}
