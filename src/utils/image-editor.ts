import { REC709_LUMINANCE_WEIGHTS, UINT8_MAX } from "../constants/image-data";
import {
    MAX_EDITOR_SIDE_PX,
    MAX_EDITOR_PIXELS
} from "../constants/image-editing";

/** Eight-bit contrast curve coefficient and midpoint; retain the established curve. */
const CONTRAST_CURVE_COEFFICIENT = 259;
const CONTRAST_MIDPOINT = 128;
/** Four evenly spaced posterization levels span the full eight-bit channel range. */
const POSTERIZATION_STEP = 85;

/** Non-destructive dialog parameters, applied to a copy of the decoded source. */
export interface ImageAdjustments {
    brightness: number;

    contrast: number;

    opacity: number;

    recolor: string;

    recolorStrength: number;

    effect: "none" | "grayscale" | "sepia" | "invert" | "posterize";

    removeBackground: boolean;

    background: string;

    tolerance: number;
}

/**
 * Fresh neutral values ensure repeated editor sessions never apply an old
 * adjustment twice.
 *
 * @returns Independent neutral image adjustment settings.
 */
export function defaultAdjustments(): ImageAdjustments {
    return {
        brightness: 0,
        contrast: 0,
        opacity: 100,
        recolor: "#4488ff",
        recolorStrength: 0,
        effect: "none",
        removeBackground: false,
        background: "#ffffff",
        tolerance: 10
    };
}

/**
 * Decode a validated HTML color input into RGB channels.
 *
 * @param hex - Six-digit hexadecimal RGB color.
 * @returns Red, green, and blue channel values.
 */
export function rgbColor(hex: string): number[] {
    return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
}

/**
 * Adjust unpremultiplied RGBA pixels in place, preserving transparency through
 * color effects.
 *
 * @param data - Original payload or numerical data before display conversion.
 * @param settings - Validated application or plugin settings.
 */
export function adjustPixels(
    data: Uint8ClampedArray,
    settings: ImageAdjustments
): void {
    const background = rgbColor(settings.background);
    const tint = rgbColor(settings.recolor);
    const shift = settings.brightness * 2.55;
    const contrast = settings.contrast * 2.55;
    const factor =
        (CONTRAST_CURVE_COEFFICIENT * (contrast + UINT8_MAX)) /
        (UINT8_MAX * (CONTRAST_CURVE_COEFFICIENT - contrast));
    const strength = settings.recolorStrength / 100;
    const threshold =
        (settings.tolerance / 100) * Math.sqrt(3 * UINT8_MAX ** 2);

    const clamp = (value: number) => Math.max(0, Math.min(UINT8_MAX, value));

    for (let i = 0; i < data.length; i += 4) {
        let r = data[i]!,
            g = data[i + 1]!,
            b = data[i + 2]!;
        if (
            settings.removeBackground &&
            Math.hypot(
                r - background[0]!,
                g - background[1]!,
                b - background[2]!
            ) <= threshold
        ) {
            data[i + 3] = 0;
        }
        r = clamp(factor * (r + shift - CONTRAST_MIDPOINT) + CONTRAST_MIDPOINT);
        g = clamp(factor * (g + shift - CONTRAST_MIDPOINT) + CONTRAST_MIDPOINT);
        b = clamp(factor * (b + shift - CONTRAST_MIDPOINT) + CONTRAST_MIDPOINT);
        if (settings.effect === "grayscale") {
            r =
                g =
                b =
                    REC709_LUMINANCE_WEIGHTS[0] * r +
                    REC709_LUMINANCE_WEIGHTS[1] * g +
                    REC709_LUMINANCE_WEIGHTS[2] * b;
        } else if (settings.effect === "sepia") {
            [r, g, b] = [
                0.393 * r + 0.769 * g + 0.189 * b,
                0.349 * r + 0.686 * g + 0.168 * b,
                0.272 * r + 0.534 * g + 0.131 * b
            ];
        } else if (settings.effect === "invert") {
            [r, g, b] = [UINT8_MAX - r, UINT8_MAX - g, UINT8_MAX - b];
        } else if (settings.effect === "posterize") {
            [r, g, b] = [r, g, b].map(
                value =>
                    Math.round(value / POSTERIZATION_STEP) * POSTERIZATION_STEP
            ) as [number, number, number];
        }
        if (strength) {
            const luminance =
                REC709_LUMINANCE_WEIGHTS[0] * r +
                REC709_LUMINANCE_WEIGHTS[1] * g +
                REC709_LUMINANCE_WEIGHTS[2] * b;
            [r, g, b] = [r, g, b].map(
                (value, channel) =>
                    value * (1 - strength) +
                    ((luminance * tint[channel]!) / UINT8_MAX) * strength
            ) as [number, number, number];
        }
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = (data[i + 3]! * settings.opacity) / 100;
    }
}

/**
 * Bound canvas allocation and reject fractional, empty, or excessive output
 * sizes.
 *
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @returns Whether the requested size fits the supported allocation limits.
 */
export function validEditorSize(width: number, height: number): boolean {
    return (
        [width, height].every(
            n => Number.isSafeInteger(n) && n > 0 && n <= MAX_EDITOR_SIDE_PX
        ) && width * height <= MAX_EDITOR_PIXELS
    );
}
