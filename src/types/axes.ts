/**
 * A source coordinate mapping: an affine grid, or exact per-index values for
 * nonuniform grids. Coordinates never change pixel placement.
 */
export interface ImageAxis {
    /** Exact coordinates in source-index order for a nonuniform axis. */
    values?: number[];

    /** Display name, such as Down range, Cross range, or Row. */
    label: string;

    /** Physical units supplied by a reader, or source pixel indices. */
    unit:
        | "m"
        | "pixel"
        | "degree"
        | "s"
        | "ms"
        | "µs"
        | "ns"
        | "Hz"
        | "kHz"
        | "MHz"
        | "GHz";

    /** Coordinate at the center of source pixel zero. */
    origin: number;

    /**
     * Signed coordinate increment per source pixel; must be finite and
     * nonzero. Ignored when exact values are supplied.
     */
    spacing: number;
}

/**
 * Independent row and column coordinate mappings for the original source grid,
 * unaffected by preview resizing.
 */
export interface ImageAxes {
    /** Mapping along increasing source row indices (vertical direction). */
    row: ImageAxis;

    /**
     * Mapping along increasing source column indices (horizontal direction).
     */
    column: ImageAxis;
}

/**
 * Validate axis labels, units, and finite nonzero sample spacing for both
 * source dimensions.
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
 */
export function axisCoordinate(axis: ImageAxis, index: number): number {
    return axis.values
        ? (axis.values[index] ?? NaN)
        : axis.origin + index * axis.spacing;
}

/**
 * Choose a small set of labeled source positions appropriate for the
 * available display extent.
 */
export function axisTicks(axis: ImageAxis, length: number, extent: number) {
    if (!Number.isSafeInteger(length) || length < 1 || extent <= 0) {
        return [];
    }

    const count =
        length === 1
            ? 1
            : Math.min(5, length, Math.max(2, Math.floor(extent / 75) + 1));

    return Array.from({ length: count }, (_, i) => {
        const index =
            count === 1 ? 0 : Math.round((i * (length - 1)) / (count - 1));

        return {
            fraction: (index + 0.5) / length,
            value: axisCoordinate(axis, index)
        };
    });
}

/** A stable plugin-supplied choice for one source dimension. */
export interface AxisOption {
    id: string;

    axis: ImageAxis;
}

/** Per-window coordinate choices, persisted independently of source data. */
export interface AxisSelection {
    row?: string;

    column?: string;
}

/** Validate bounded, uniquely named choices and their exact source dimensions. */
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

/** Validate saved coordinate identifiers without requiring the plugin to be installed. */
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
