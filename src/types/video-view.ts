/** Non-destructive video display settings, independent of the original encoded stream. */
export interface VideoAppearance {
    rotation: 0 | 90 | 180 | 270;

    flipX: boolean;

    flipY: boolean;

    brightness: number;

    contrast: number;

    saturation: number;

    opacity: number;

    effect: "none" | "grayscale" | "sepia" | "invert";
}

/**
 * Neutral viewing settings; percentage controls use 100 as their original
 * value.
 *
 * @returns Independent neutral video display settings.
 */
export function defaultVideoAppearance(): VideoAppearance {
    return {
        rotation: 0,
        flipX: false,
        flipY: false,
        brightness: 100,
        contrast: 100,
        saturation: 100,
        opacity: 100,
        effect: "none"
    };
}

/**
 * Validate saved viewing settings before they reach canvas or CSS.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated saved viewing settings before they reach canvas or CSS.
 */
export function isVideoAppearance(value: unknown): value is VideoAppearance {
    if (!value || typeof value !== "object") {
        return false;
    }
    const item = value as VideoAppearance;
    return (
        [0, 90, 180, 270].includes(item.rotation) &&
        typeof item.flipX === "boolean" &&
        typeof item.flipY === "boolean" &&
        [item.brightness, item.contrast, item.saturation].every(
            n => Number.isFinite(n) && n >= 0 && n <= 200
        ) &&
        Number.isFinite(item.opacity) &&
        item.opacity >= 0 &&
        item.opacity <= 100 &&
        ["none", "grayscale", "sepia", "invert"].includes(item.effect)
    );
}

/**
 * Use identical filter math for playback, eyedropper sampling, and captured
 * PNGs.
 *
 * @param view - Current pan, zoom, and linked-image view state.
 * @returns Use identical filter math for playback, eyedropper sampling, and
 * captured PNGs.
 */
export function videoFilter(view: VideoAppearance): string {
    return (
        `brightness(${view.brightness}%) contrast(${view.contrast}%) saturate(${view.saturation}%) opacity(${view.opacity}%)` +
        (view.effect === "none" ? "" : ` ${view.effect}(1)`)
    );
}

/**
 * Invert the displayed rotation and reflection to locate a source-frame
 * sample.
 *
 * @param x - Horizontal position in the operation’s coordinate system.
 * @param y - Vertical position in the operation’s coordinate system.
 * @param view - Current pan, zoom, and linked-image view state.
 * @returns Invert the displayed rotation and reflection to locate a
 * source-frame sample.
 */
export function videoSourcePoint(x: number, y: number, view: VideoAppearance) {
    let column = x,
        row = y;
    if (view.rotation === 90) {
        [column, row] = [y, 1 - x];
    } else if (view.rotation === 180) {
        [column, row] = [1 - x, 1 - y];
    } else if (view.rotation === 270) {
        [column, row] = [1 - y, x];
    }
    return {
        x: view.flipX ? 1 - column : column,
        y: view.flipY ? 1 - row : row
    };
}
