import type { SliceData, SliceOrientation } from "@nova/plugin-sdk";
import { axisCoordinate } from "../types/axes";
import type { ImageInfo } from "../types/image";

/**
 * Slice handlers return source pixel positions; display them in the image's
 * axes.
 *
 * @param data - Original payload or numerical data before display conversion.
 * @param image - Source image information and its current viewing state.
 * @param orientation - Horizontal or vertical source slice orientation.
 * @returns Coordinate axes matching the slice’s original source positions.
 */
export function sliceAxes(
    data: SliceData,
    image: ImageInfo,
    orientation: SliceOrientation
): SliceData {
    const dimension = orientation === "horizontal" ? "column" : "row";

    let axis;

    if (image.axisSelection?.[dimension]) {
        axis = image.axes?.[dimension];
    } else {
        axis = data.positionAxis ?? image.axes?.[dimension];
    }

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
 *
 * @param image - Source image information and its current viewing state.
 * @param orientation - Horizontal or vertical source slice orientation.
 * @param index - Zero-based source or collection index.
 * @returns A readable source-pixel or physical slice position.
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
