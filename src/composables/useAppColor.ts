import { computed, ref } from "vue";

export const appColors = [
    {
        label: "Blue",
        value: "blue",
        primary: "#1976d2",
        title: "#234c78",
        darkTitle: "#172b42",
        darkText: "#a8d3ff",
        tint: "#eaf3fc",
        darkTint: "#293f58"
    },
    {
        label: "Teal",
        value: "teal",
        primary: "#00796b",
        title: "#115e59",
        darkTitle: "#133532",
        darkText: "#99f6e4",
        tint: "#e6f7f4",
        darkTint: "#214540"
    },
    {
        label: "Green",
        value: "green",
        primary: "#2e7d32",
        title: "#285c30",
        darkTitle: "#19351f",
        darkText: "#b9e8bb",
        tint: "#edf7ed",
        darkTint: "#29432e"
    },
    {
        label: "Purple",
        value: "purple",
        primary: "#7b1fa2",
        title: "#62377d",
        darkTitle: "#30203f",
        darkText: "#e9c2ff",
        tint: "#f5edfa",
        darkTint: "#433052"
    },
    {
        label: "Orange",
        value: "orange",
        primary: "#b45309",
        title: "#8c4013",
        darkTitle: "#402718",
        darkText: "#fed7aa",
        tint: "#fff3e6",
        darkTint: "#503622"
    },
    {
        label: "Slate",
        value: "slate",
        primary: "#546e7a",
        title: "#455a64",
        darkTitle: "#263238",
        darkText: "#cfd8dc",
        tint: "#edf2f4",
        darkTint: "#35454d"
    }
] as const;

export type AppColor = (typeof appColors)[number]["value"];
export const defaultAppColor: AppColor = "blue";
const storageKey = "nova.settings.color";

/** Reject unsupported stored or submitted application colors. */
export function validateAppColor(value: unknown): AppColor {
    const color = appColors.find(item => item.value === value);

    if (!color) {
        throw new Error("Choose a supported application color.");
    }

    return color.value;
}

/** Restore a saved application color, using blue for missing or invalid storage. */
function loadAppColor(): AppColor {
    try {
        return validateAppColor(
            localStorage.getItem(storageKey) ?? defaultAppColor
        );
    } catch {
        return defaultAppColor;
    }
}

export const selectedAppColor = ref<AppColor>(loadAppColor());
export const previewAppColor = ref<AppColor | null>(null);
export const activeAppColor = computed(
    () => previewAppColor.value ?? selectedAppColor.value
);

/** Persist before changing the shared preference. */
export function saveAppColor(value: AppColor): void {
    const color = validateAppColor(value);

    localStorage.setItem(storageKey, color);
    selectedAppColor.value = color;
}
