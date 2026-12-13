import type { ImageAxes } from "@nova/plugin-sdk";
import { axisCoordinate, validateImageAxes } from "../types/axes";
import type { ImageInfo } from "../types/image";

/**
 * Axis interpretation proposed by one attached metadata file, including its
 * schema, selection policy, or validation failure.
 */
export interface MetadataAxesCandidate {
    path: string;

    name: string;

    axes?: ImageAxes;

    /** Recognized metadata convention used to interpret the axes. */
    schema?: string;

    /**
     * Whether this interpretation may be selected without explicit user
     * confirmation.
     */
    automatic?: boolean;

    /** Validation failure explaining why this candidate cannot supply axes. */
    error?: string;
}

/**
 * Treat a non-null object as metadata, otherwise return an empty record
 * for safe field access.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Treat a non-null object as metadata, otherwise return an empty
 * record for safe field access.
 */
function object(value: unknown): Record<string, unknown> {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    return {};
}

/**
 * Require metadata dimensions to match the source image pixel grid.
 *
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @param image - Source image information and its current viewing state.
 */
function dimensions(width: unknown, height: unknown, image: ImageInfo) {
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

/**
 * Interpret the application-neutral explicit image-axes schema.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param image - Source image information and its current viewing state.
 * @returns Interpret the application-neutral explicit image-axes schema.
 */
function parseAxes(value: unknown, image: ImageInfo) {
    const data = object(value);
    if (data.axes === undefined) {
        return undefined;
    }
    const size = object(data.image);
    if (size.name !== undefined && size.name !== image.name) {
        throw new Error("Axis metadata names a different image.");
    }
    const rawAxes = object(data.axes);
    if (
        ![object(rawAxes.row).unit, object(rawAxes.column).unit].every(
            unit => unit === "m" || unit === "pixel"
        )
    ) {
        throw new Error(
            "Axes require explicit meter (m) or pixel units; geographic coordinates need projection."
        );
    }
    dimensions(data.width ?? size.width, data.height ?? size.height, image);
    const axes = validateImageAxes(data.axes);
    if (
        !Number.isFinite(axisCoordinate(axes.row, image.height! - 1)) ||
        !Number.isFinite(axisCoordinate(axes.column, image.width! - 1))
    ) {
        throw new Error("Axis coordinates exceed the supported numeric range.");
    }
    return {
        axes: { row: { ...axes.row }, column: { ...axes.column } },
        schema: "Image axes",
        automatic: true
    };
}

/**
 * Inspect attached JSON files for compatible axes while retaining per-file
 * validation notices.
 *
 * @param image - Source image information and its current viewing state.
 * @returns Compatible attached coordinate candidates and validation notices.
 */
export function metadataAxesCandidates(
    image: ImageInfo
): MetadataAxesCandidate[] {
    return (image.attachedMetadata ?? []).map(item => {
        const base = { path: item.path, name: item.name };

        if (item.error) {
            return { ...base, error: "Metadata is unavailable." };
        }

        try {
            if (item.axesError) {
                return { ...base, error: item.axesError };
            }
            const supplied = item.axisInterpretation;
            if (supplied) {
                dimensions(supplied.width, supplied.height, image);
                validateImageAxes(supplied.axes);
            }
            const parsed = supplied ?? parseAxes(item.data, image);

            if (parsed) {
                return { ...base, ...parsed };
            }
            return {
                ...base,
                error: "No supported axis schema found; metadata is available for reference."
            };
        } catch (cause) {
            return {
                ...base,
                error: cause instanceof Error ? cause.message : String(cause)
            };
        }
    });
}

/**
 * Compare both axis labels, units, origins, and spacings for
 * coordinate-source equivalence.
 *
 * @param a - Point or value a participating in the equal axes calculation.
 * @param b - Point or value b participating in the equal axes calculation.
 * @returns Whether both coordinate mappings have identical definitions.
 */
function equalAxes(a: ImageAxes, b: ImageAxes) {
    return (["row", "column"] as const).every(
        key =>
            a[key].label === b[key].label &&
            a[key].unit === b[key].unit &&
            a[key].origin === b[key].origin &&
            a[key].spacing === b[key].spacing &&
            (a[key].values === b[key].values ||
                (!!a[key].values &&
                    !!b[key].values &&
                    a[key].values!.length === b[key].values!.length &&
                    a[key].values!.every(
                        (value, index) => value === b[key].values![index]
                    )))
    );
}

/**
 * Preserve embedded coordinates unless the user explicitly chooses another
 * source.
 *
 * @param image - Source image information and its current viewing state.
 * @param preference - Saved appearance or application preference.
 * @returns The selected metadata coordinate interpretation.
 */
export function resolveMetadataAxes(
    image: ImageInfo,
    preference?: string
): ImageInfo {
    const embedded =
        image.axesSource !== undefined ? image.embeddedAxes : image.axes;
    const {
        axes: _axes,
        embeddedAxes: _embedded,
        axesSource: _source,
        axesNotice: _notice,
        ...base
    } = image;
    let axes = embedded,
        source = embedded ? "embedded" : "pixel",
        notice: string | undefined;
    const candidates = metadataAxesCandidates(image).filter(item => item.axes);

    if (preference && preference !== "embedded") {
        const selected = candidates.find(item => item.path === preference);

        if (selected?.axes) {
            axes = selected.axes;
            source = selected.path;
        } else {
            notice =
                "Selected metadata axes are unavailable; using embedded or pixel coordinates.";
        }
    } else if (!embedded && preference === undefined && candidates.length) {
        const first = candidates[0]!;

        if (
            candidates.every(item => equalAxes(item.axes!, first.axes!)) &&
            candidates.every(item => item.automatic)
        ) {
            axes = first.axes;
            source = first.path;
        } else {
            notice = candidates.every(item =>
                equalAxes(item.axes!, first.axes!)
            )
                ? "Source-grid metadata found. Use these axes only if this image uses the same pixel grid."
                : "Metadata files define different axes. Choose which file to use.";
        }
    }

    return {
        ...base,
        axesSource: source,
        ...(axes && { axes }),
        ...(embedded && { embeddedAxes: embedded }),
        ...(notice && { axesNotice: notice })
    };
}
