import { expect, test } from "vitest";
import {
    axisCoordinate,
    axisTicks,
    isAxisSelection,
    validateAxisOptions
} from "../../../src/types/axes";
import type { ImageInfo } from "../../../src/types/image";
import {
    applyAxisSelection,
    chooseAxis,
    resetAxisSelection
} from "../../../src/utils/axis-selection";
import { sliceAxes, slicePosition } from "../../../src/utils/slice-axes";

const index = {
    label: "Vector index",
    unit: "pixel" as const,
    origin: 0,
    spacing: 1
};
const times = {
    label: "Elapsed transmit time",
    unit: "s" as const,
    origin: 0,
    spacing: 1,
    values: [0, 0.03, 0.1, 0.11]
};
const image: ImageInfo = {
    name: "source",
    path: "/source",
    pluginId: "coordinates",
    pluginName: "Coordinates",
    width: 3,
    height: 4,
    axes: { row: times, column: { ...index, label: "Sample index" } },
    axisOptions: {
        row: [
            { id: "index", axis: index },
            { id: "time", axis: times }
        ]
    }
};

test("exact nonuniform coordinates retain source-index placement and slice sample order", () => {
    expect(axisCoordinate(times, 2)).toBe(0.1);
    expect(axisTicks(times, 4, 400).map(tick => tick.value)).toEqual([
        0, 0.03, 0.1, 0.11
    ]);
    const data = {
        points: [
            { position: 0, value: 10 },
            { position: 2, value: 30 }
        ],
        positionLabel: "Vector",
        valueLabel: "Amplitude",
        positionAxis: times
    };
    expect(
        sliceAxes(data, image, "vertical").points.map(point => point.position)
    ).toEqual([0, 0.1]);
    const chosen = chooseAxis(image, "row", "index");
    expect(
        sliceAxes(data, chosen, "vertical").points.map(point => point.position)
    ).toEqual([0, 2]);
    expect(slicePosition(chosen, "horizontal", 2)).toBe(
        "Vector index 2 pixel (row 2)"
    );
    expect(chosen.axisSelection).toEqual({ row: "index" });
    expect(resetAxisSelection(chosen).axes).toEqual(image.axes);
    expect(resetAxisSelection(chosen).axisSelection).toBeUndefined();
    expect(image.axes?.row).toEqual(times);
    expect(applyAxisSelection(image, { row: "index" }).axes?.row).toEqual(
        index
    );
    expect(applyAxisSelection(image, { row: "missing" }).axes?.row).toEqual(
        times
    );
});

test("coordinate option validation rejects wrong dimensions, duplicate IDs, and nonfinite tables", () => {
    expect(validateAxisOptions(image.axisOptions!.row, 4)).toEqual(
        image.axisOptions!.row
    );
    for (const options of [
        [{ id: "time", axis: { ...times, values: [0, 1] } }],
        [{ id: "time", axis: { ...times, values: [0, 1, NaN, 3] } }],
        [
            { id: "same", axis: index },
            { id: "same", axis: times }
        ],
        [{ id: "../bad", axis: index }]
    ]) {
        expect(() => validateAxisOptions(options, 4)).toThrow();
    }
    expect(isAxisSelection({ row: "transmit-time", column: "index" })).toBe(
        true
    );
    for (const selection of [
        null,
        [],
        { row: "../bad" },
        { row: 2 },
        { other: "index" }
    ]) {
        expect(isAxisSelection(selection)).toBe(false);
    }
});

test("axis options reject invalid source lengths, malformed lists, and overflowing coordinates", () => {
    for (const length of [0, -1, 1.5, NaN]) {
        expect(() => validateAxisOptions([], length)).toThrow(
            "source dimension"
        );
    }
    expect(() => validateAxisOptions(null, 2)).toThrow("axis options");
    expect(() =>
        validateAxisOptions(Array(17).fill({ id: "index", axis: index }), 2)
    ).toThrow("axis options");
    expect(() =>
        validateAxisOptions(
            [
                {
                    id: "overflow",
                    axis: {
                        ...index,
                        origin: Number.MAX_VALUE,
                        spacing: Number.MAX_VALUE
                    }
                }
            ],
            2
        )
    ).toThrow("axis coordinates");
});
