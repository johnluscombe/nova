import type { ImageAxes } from "../../../../src/types/axes";
import type { MetadataImageContext } from "../../../../src/types/metadata";

import {
    object,
    number,
    spacing,
    dimensions
} from "../../scientific/metadata-axes.ts";

/**
 * Interpret SIDD coordinate metadata and report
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
    if (root.SIDD === undefined && root.Measurement === undefined) {
        return undefined;
    }
    const data = object(root.SIDD ?? value);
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
    } else if (data.Measurement !== undefined) {
        const measurement = object(data.Measurement),
            size = object(measurement.PixelFootprint);

        dimensions(size.Col, size.Row, image);

        const plane = object(measurement.PlaneProjection),
            steps = object(plane.SampleSpacing),
            point = object(object(plane.ReferencePoint).Point);

        axes = {
            row: {
                label: "Row distance",
                unit: "m",
                spacing: spacing(steps.Row),
                origin: -number(point.Row, "Reference row") * spacing(steps.Row)
            },
            column: {
                label: "Column distance",
                unit: "m",
                spacing: spacing(steps.Col),
                origin:
                    -number(point.Col, "Reference column") * spacing(steps.Col)
            }
        };
        schema = "SIDD plane projection";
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
            String(image.metadata?.Format).startsWith("SIDD"),
        axes: {
            row: { ...axes.row },
            column: { ...axes.column }
        }
    };
}
