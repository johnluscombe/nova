import type {
    ImageAxis,
    ImageAxes,
    AxisOption,
    AxisSelection
} from "@nova/plugin-sdk";

/**
 * Validate axis labels, units, and finite nonzero sample spacing for both
 * source dimensions.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated row and column coordinate mappings.
 */
export function validateImageAxes(value: unknown): ImageAxes {
    const axes = value as ImageAxes | null;

    if (
        !axes ||
        ![axes.row, axes.column].every(
            axis =>
                axis &&
                typeof axis.label === "string" &&
                axis.label.trim().length > 0 &&
                axis.label.length <= 100 &&
                [
                    "m",
                    "pixel",
                    "degree",
                    "s",
                    "ms",
                    "µs",
                    "ns",
                    "Hz",
                    "kHz",
                    "MHz",
                    "GHz"
                ].includes(axis.unit) &&
                Number.isFinite(axis.origin) &&
                Number.isFinite(axis.spacing) &&
                axis.spacing !== 0 &&
                (axis.values === undefined ||
                    (Array.isArray(axis.values) &&
                        axis.values.length > 0 &&
                        axis.values.length <= 65536 &&
                        axis.values.every(
                            value =>
                                typeof value === "number" &&
                                Number.isFinite(value)
                        )))
        )
    ) {
        throw new Error("Invalid image axes.");
    }

    return axes;
}

/**
 * Convert a zero-based source pixel center to its axis coordinate.
 *
 * @param axis - Source dimension or coordinate mapping being selected.
 * @param index - Zero-based source or collection index.
 * @returns Coordinate value at the requested source pixel center.
 */
export function axisCoordinate(axis: ImageAxis, index: number): number {
    if (axis.values) {
        return axis.values[index] ?? NaN;
    }
    return axis.origin + index * axis.spacing;
}

/**
 * Choose a small set of labeled source positions appropriate for the
 * available display extent.
 *
 * @param axis - Source dimension or coordinate mapping being selected.
 * @param length - Number of source positions or values.
 * @param extent - Extent used by axis ticks.
 * @returns Labeled source positions fitted to the available display extent.
 */
export function axisTicks(axis: ImageAxis, length: number, extent: number) {
    if (!Number.isSafeInteger(length) || length < 1 || extent <= 0) {
        return [];
    }

    let count;

    if (length === 1) {
        count = 1 as const;
    } else {
        count = Math.min(5, length, Math.max(2, Math.floor(extent / 75) + 1));
    }

    return Array.from({ length: count }, (_, i) => {
        const index =
            count === 1 ? 0 : Math.round((i * (length - 1)) / (count - 1));

        return {
            fraction: (index + 0.5) / length,
            value: axisCoordinate(axis, index)
        };
    });
}

/**
 * Validate bounded, uniquely named choices and their exact source dimensions.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param length - Number of source positions or values.
 * @returns Validated, uniquely identified coordinate choices.
 */
export function validateAxisOptions(
    value: unknown,
    length: number
): AxisOption[] {
    if (!Number.isSafeInteger(length) || length < 1) {
        throw new Error("Invalid axis source dimension.");
    }
    if (!Array.isArray(value) || value.length > 16) {
        throw new Error("Invalid axis options.");
    }
    const ids = new Set<string>();
    for (const option of value) {
        if (
            !option ||
            typeof option.id !== "string" ||
            !/^[a-z][a-z0-9-]{0,60}$/.test(option.id) ||
            ids.has(option.id)
        ) {
            throw new Error("Invalid axis option identifier.");
        }
        ids.add(option.id);
        validateImageAxes({ row: option.axis, column: option.axis });
        if (option.axis.values && option.axis.values.length !== length) {
            throw new Error(
                "Axis coordinates do not match the source dimension."
            );
        }
        if (!Number.isFinite(axisCoordinate(option.axis, length - 1))) {
            throw new Error("Invalid axis coordinates.");
        }
    }
    return value;
}

/**
 * Validate saved coordinate identifiers without requiring the plugin to be
 * installed.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Whether the saved value contains valid coordinate identifiers.
 */
export function isAxisSelection(value: unknown): value is AxisSelection {
    return (
        !!value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.entries(value).every(
            ([key, id]) =>
                ["row", "column"].includes(key) &&
                typeof id === "string" &&
                /^[a-z][a-z0-9-]{0,60}$/.test(id)
        )
    );
}
