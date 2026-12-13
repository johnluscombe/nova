import { ref } from "vue";
import {
    PERCENTILE_OPTION_COUNT,
    MAX_PERCENTILE,
    MIN_PERCENTILE
} from "../constants/statistics";
import {
    MIN_WIDGET_WIDTH_PX,
    MIN_WIDGET_HEIGHT_PX,
    MAX_WIDGET_DIMENSION_PX,
    DEFAULT_WIDGET_WIDTH_PX,
    DEFAULT_WIDGET_HEIGHT_PX
} from "../constants/window-layout";

export const defaultPercentiles = [1, 5, 25, 50, 75, 95, 99];
const storageKey = "nova.settings.percentiles";

/**
 * Validate percentile integers from 0 through 100 and return unique,
 * sorted selections.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Unique validated percentile selections in ascending order.
 */
export function validatePercentiles(value: unknown): number[] {
    if (
        !Array.isArray(value) ||
        !value.length ||
        value.length > PERCENTILE_OPTION_COUNT ||
        !value.every(
            item =>
                typeof item === "number" &&
                Number.isInteger(item) &&
                item >= MIN_PERCENTILE &&
                item <= MAX_PERCENTILE
        )
    ) {
        throw new Error(
            `Select at least one percentile from ${MIN_PERCENTILE} to ${MAX_PERCENTILE}.`
        );
    }

    return [...new Set(value)].sort((a, b) => a - b);
}

/**
 * Load saved percentile preferences, falling back to defaults for missing
 * or corrupt storage.
 *
 * @returns Loaded saved percentile preferences, falling back to defaults for
 * missing or corrupt storage.
 */
function loadPercentiles(): number[] {
    try {
        const saved = localStorage.getItem(storageKey);

        if (saved) {
            return validatePercentiles(JSON.parse(saved));
        }
        return [...defaultPercentiles];
    } catch {
        return [...defaultPercentiles];
    }
}

export const selectedPercentiles = ref(loadPercentiles());

/**
 * Persist a validated percentile selection before updating the shared
 * reactive preference.
 *
 * @param percentiles - Selected whole-number percentiles from 0 through 100.
 */
export function savePercentiles(percentiles: number[]): void {
    const values = validatePercentiles(percentiles);

    localStorage.setItem(storageKey, JSON.stringify(values));
    selectedPercentiles.value = values;
}

/**
 * Filter percentile fields using the current settings while retaining
 * unrelated statistics fields.
 *
 * @param statistics - Source statistics indexed by their human-readable
 * labels.
 * @returns Statistics filtered using the currently selected percentiles.
 */
export function visibleStatistics(
    statistics: Record<string, string | number | boolean | null>
) {
    return Object.fromEntries(
        Object.entries(statistics).filter(([label]) => {
            const match = /^(\d+)(?:st|nd|rd|th) percentile$/.exec(label);

            return (
                !match || selectedPercentiles.value.includes(Number(match[1]))
            );
        })
    );
}

/** Default widget dimensions in workspace CSS pixels. */
export interface WidgetWindowSize {
    width: number;
    height: number;
}

export const defaultWidgetWindowSize: WidgetWindowSize = {
    width: DEFAULT_WIDGET_WIDTH_PX,
    height: DEFAULT_WIDGET_HEIGHT_PX
};
const widgetSizeStorageKey = "nova.settings.widgetWindowSize";

/**
 * Validate whole-pixel widget dimensions against the workspace's minimum size.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated whole-pixel widget dimensions.
 */
export function validateWidgetWindowSize(value: unknown): WidgetWindowSize {
    const size = value as WidgetWindowSize | null;

    if (
        !size ||
        !Number.isInteger(size.width) ||
        !Number.isInteger(size.height) ||
        size.width < MIN_WIDGET_WIDTH_PX ||
        size.width > MAX_WIDGET_DIMENSION_PX ||
        size.height < MIN_WIDGET_HEIGHT_PX ||
        size.height > MAX_WIDGET_DIMENSION_PX
    ) {
        throw new Error(
            `Widget width must be ${MIN_WIDGET_WIDTH_PX}–${MAX_WIDGET_DIMENSION_PX} px and height ${MIN_WIDGET_HEIGHT_PX}–${MAX_WIDGET_DIMENSION_PX} px, in whole pixels.`
        );
    }

    return { width: size.width, height: size.height };
}

/**
 * Restore validated defaults without letting corrupt preferences prevent
 * startup.
 *
 * @returns Restored validated defaults without letting corrupt preferences
 * prevent startup.
 */
function loadWidgetWindowSize(): WidgetWindowSize {
    try {
        const saved = localStorage.getItem(widgetSizeStorageKey);

        if (saved) {
            return validateWidgetWindowSize(JSON.parse(saved));
        }
        return { ...defaultWidgetWindowSize };
    } catch {
        return { ...defaultWidgetWindowSize };
    }
}

export const widgetWindowSize = ref(loadWidgetWindowSize());

/**
 * Persist widget defaults before publishing them to newly created widgets.
 *
 * @param value - Untrusted or current value to validate or transform.
 */
export function saveWidgetWindowSize(value: WidgetWindowSize): void {
    const size = validateWidgetWindowSize(value);

    localStorage.setItem(widgetSizeStorageKey, JSON.stringify(size));
    widgetWindowSize.value = size;
}
