import type { MetadataImageContext } from "@nova/plugin-sdk";

/**
 * Treat a non-null object as metadata, otherwise return an empty record
 * for safe field access.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Treat a non-null object as metadata, otherwise return an empty
 * record for safe field access.
 */
export function object(value: unknown): Record<string, unknown> {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    return {};
}

/**
 * Require a finite numeric metadata value and report the offending field
 * when invalid.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param name - Display name or stable key used to identify the target.
 * @returns Require a finite numeric metadata value and report the offending
 * field when invalid.
 */
export function number(value: unknown, name: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`${name} must be a finite number.`);
    }

    return value;
}

/**
 * Require a positive, finite physical sample spacing.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Require a positive, finite physical sample spacing.
 */
export function spacing(value: unknown): number {
    const result = number(value, "Pixel spacing");

    if (result <= 0) {
        throw new Error("Pixel spacing must be positive.");
    }

    return result;
}

/**
 * Require metadata dimensions to match the source image pixel grid.
 *
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @param image - Source image information and its current viewing state.
 */
export function dimensions(
    width: unknown,
    height: unknown,
    image: MetadataImageContext
) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) {
        throw new Error(
            "Axis metadata must include integer image width and height."
        );
    }

    if (width !== image.width || height !== image.height) {
        throw new Error(
            "Metadata dimensions do not match this image's pixel grid."
        );
    }
}
