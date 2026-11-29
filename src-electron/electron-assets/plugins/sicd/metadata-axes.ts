import type { ImageAxes } from "../../../../src/types/axes";
import type { MetadataImageContext } from "../../../../src/types/metadata";

import {
    object,
    number,
    spacing,
    dimensions
} from "../../scientific/metadata-axes.ts";

/**
 * Derive meter axes from a supported SICD grid, scene-center pixel, and
 * chip offsets.
 */
function sicdAxes(
    data: Record<string, unknown>,
    image: MetadataImageContext
): ImageAxes {
    const grid = object(data.Grid),
        pixels = object(data.ImageData),
        center = object(pixels.SCPPixel);

    dimensions(pixels.NumCols, pixels.NumRows, image);

    const labels: Record<string, [string, string]> = {
        XRGYCR: ["Down-range", "Cross-range"],
        RGAZIM: ["Down-range", "Cross-range (azimuth)"],
        RGZERO: ["Down-range", "Cross-range (azimuth)"],
        XCTYAT: ["Cross-track", "Along-track"],
        PLANE: ["Row distance", "Column distance"]
    };

    if (typeof grid.Type !== "string" || !labels[grid.Type]) {
        throw new Error("Unsupported SICD grid type.");
    }

    const axes = {} as ImageAxes;

    for (const [key, direction, offset, label] of [
        ["row", "Row", "FirstRow", labels[grid.Type]![0]],
        ["column", "Col", "FirstCol", labels[grid.Type]![1]]
    ] as const) {
        const step = spacing(object(grid[direction]).SS);
        const first = number(pixels[offset], offset);

        if (!Number.isSafeInteger(first) || first < 0) {
            throw new Error("SICD chip offsets must be nonnegative integers.");
        }

        axes[key] = {
            label,
            unit: "m",
            spacing: step,
            origin:
                (first - number(center[direction], "Scene-center pixel")) * step
        };
    }

    return axes;
}

/**
 * Interpret SICD coordinate metadata and report
 * its override policy.
 */
export function parseMetadataAxes(
    value: unknown,
    image: MetadataImageContext
):
    | {
          axes: ImageAxes;

          schema: string;

          automatic: boolean;
      }
    | undefined {
    const root = object(value);
    if (
        root.SICD === undefined &&
        !(root.Grid !== undefined && root.ImageData !== undefined)
    ) {
        return undefined;
    }
    const data = object(root.SICD ?? value);
    let axes: ImageAxes, schema: string;

    if (data.axes !== undefined) {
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
        axes = data.axes as ImageAxes;
        schema = "Image axes";
    } else if (data.Grid !== undefined && data.ImageData !== undefined) {
        axes = sicdAxes(data, image);
        schema = "SICD";
    } else {
        return undefined;
    }

    // The plugin host validates the returned axis contract before exposing it.

    if (
        !Number.isFinite(
            axes.row.origin + axes.row.spacing * (image.height! - 1)
        ) ||
        !Number.isFinite(
            axes.column.origin + axes.column.spacing * (image.width! - 1)
        )
    ) {
        throw new Error("Axis coordinates exceed the supported numeric range.");
    }

    return {
        schema,
        automatic:
            schema === "Image axes" ||
            String(image.metadata?.Format).startsWith("SICD"),
        axes: {
            row: { ...axes.row },
            column: { ...axes.column }
        }
    };
}
