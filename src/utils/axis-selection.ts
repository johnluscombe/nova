import type { AxisSelection } from "@nova/plugin-sdk";
import type { ImageInfo } from "../types/image";

/**
 * Apply per-window choices using the current reader's validated source
 * mappings.
 *
 * @param image - Source image information and its current viewing state.
 * @param selection - Selected source bounds, indices, or coordinate
 * identifiers.
 * @returns Source coordinates with the window’s selected axis choices applied.
 */
export function applyAxisSelection(
    image: ImageInfo,
    selection = image.axisSelection
): ImageInfo {
    if (!selection) {
        return image;
    }
    const base = image.axisBase ?? image.axes;
    const axes = base ? { ...base } : undefined;
    for (const dimension of ["row", "column"] as const) {
        const option = image.axisOptions?.[dimension]?.find(
            item => item.id === selection[dimension]
        );
        if (axes && option) {
            axes[dimension] = option.axis;
        }
    }
    return {
        ...image,
        ...(axes && base && { axes, axisBase: base }),
        axisSelection: { ...selection }
    };
}

/**
 * Update one coordinate without changing the other axis or the source samples.
 *
 * @param image - Source image information and its current viewing state.
 * @param dimension - Dimension used by choose axis.
 * @param id - Stable identifier of the target window, item, or request.
 * @returns Updated coordinate selection for the chosen dimension.
 */
export function chooseAxis(
    image: ImageInfo,
    dimension: "row" | "column",
    id: string
): ImageInfo {
    return applyAxisSelection(image, {
        ...image.axisSelection,
        [dimension]: id
    } as AxisSelection);
}

/**
 * Recover the metadata coordinate source before resolving another display
 * override.
 *
 * @param image - Source image information and its current viewing state.
 * @returns Coordinate selection reset to the source metadata.
 */
export function resetAxisSelection(image: ImageInfo): ImageInfo {
    const restored = {
        ...image,
        ...(image.axisBase && { axes: image.axisBase })
    };
    delete restored.axisBase;
    delete restored.axisSelection;
    return restored;
}
