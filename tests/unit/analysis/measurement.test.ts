import { expect, test } from "vitest";
import { measureImage } from "../../../src/utils/measurement";
import type { ImageAxes } from "../../../src/types/axes";

const axes: ImageAxes = {
    row: { label: "Down range", unit: "m", origin: 1000000, spacing: -2 },
    column: { label: "Cross range", unit: "m", origin: -50000, spacing: 3 }
};

test("distance uses signed anisotropic meter spacing independently of origin", () => {
    const points = [
        { row: 10, column: 20 },
        { row: 14, column: 22 }
    ];
    expect(measureImage("distance", points, axes)).toEqual({
        value: 10,
        unit: "m"
    });
    expect(measureImage("distance", points)?.value).toBeCloseTo(Math.sqrt(20));
});

test("area supports either winding and angle uses the selected vertex in the image grid", () => {
    const points = [
        { row: 1, column: 1 },
        { row: 1, column: 3 },
        { row: 4, column: 3 },
        { row: 4, column: 1 }
    ];
    expect(measureImage("area", points, axes)).toEqual({
        value: 36,
        unit: "m²"
    });
    expect(measureImage("area", [...points].reverse(), axes)).toEqual({
        value: 36,
        unit: "m²"
    });
    expect(measureImage("angle", points.slice(0, 3), axes)).toEqual({
        value: 90,
        unit: "°"
    });
    const diagonal = [
        { row: 1, column: 1 },
        { row: 0, column: 0 },
        { row: 0, column: 1 }
    ];
    expect(measureImage("angle", diagonal, axes)?.value).toBeCloseTo(
        (Math.atan2(2, 3) * 180) / Math.PI
    );
});

test("mixed domains and geographic coordinates fall back to pixels rather than misleading physical quantities", () => {
    const points = [
        { row: 0, column: 0 },
        { row: 3, column: 4 }
    ];
    expect(
        measureImage("distance", points, {
            ...axes,
            row: { ...axes.row, unit: "s" }
        })
    ).toEqual({ value: 5, unit: "px" });
    const geographic: ImageAxes = {
        row: { ...axes.row, unit: "degree" },
        column: { ...axes.column, unit: "degree" }
    };
    expect(measureImage("distance", points, geographic)).toEqual({
        value: 5,
        unit: "px"
    });
    expect(
        measureImage("angle", [points[0]!, points[0]!, points[1]!], axes)
    ).toBeUndefined();
    expect(measureImage("area", points)).toBeUndefined();
});
