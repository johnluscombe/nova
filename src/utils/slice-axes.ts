import { axisCoordinate } from "../types/axes";
import type { ImageInfo } from "../types/image";
import type { SliceData, SliceOrientation } from "@nova/plugin-sdk";

/**
 * Slice handlers return source pixel positions; display them in the image's
 * axes.
 */
export function sliceAxes(
    data: SliceData,
    image: ImageInfo,
    orientation: SliceOrientation
): SliceData {
    const dimension = orientation === "horizontal" ? "column" : "row";
    const axis = image.axisSelection?.[dimension]
        ? image.axes?.[dimension]
        : (data.positionAxis ?? image.axes?.[dimension]);

    if (!axis) {
        return data;
    }

    return {
        ...data,
        positionLabel: `${axis.label} (${axis.unit})`,
        points: data.points.map(point => ({
            ...point,
            position: axisCoordinate(axis, point.position)
        }))
    };
}

/**
 * Format the selected source row or column using its physical axis when
 * available.
 */
export function slicePosition(
    image: ImageInfo,
    orientation: SliceOrientation,
    index: number
): string {
    const horizontal = orientation === "horizontal";
    const pixel = `${horizontal ? "row" : "column"} ${index}`;
    const axis = image.axes?.[horizontal ? "row" : "column"];

    if (!axis) {
        return pixel;
    }

    const value = Number(axisCoordinate(axis, index).toPrecision(10));

    return `${axis.label} ${value} ${axis.unit} (${pixel})`;
}
