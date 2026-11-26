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

/** Fresh neutral values ensure repeated editor sessions never apply an old adjustment twice. */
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

/** Decode a validated HTML color input into RGB channels. */
export function rgbColor(hex: string): number[] {
    return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
}

/** Adjust unpremultiplied RGBA pixels in place, preserving transparency through color effects. */
export function adjustPixels(
    data: Uint8ClampedArray,
    settings: ImageAdjustments
): void {
    const background = rgbColor(settings.background);
    const tint = rgbColor(settings.recolor);
    const shift = settings.brightness * 2.55;
    const contrast = settings.contrast * 2.55;
    const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
    const strength = settings.recolorStrength / 100;
    const threshold = (settings.tolerance / 100) * Math.sqrt(3 * 255 ** 2);
    const clamp = (value: number) => Math.max(0, Math.min(255, value));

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
        r = clamp(factor * (r + shift - 128) + 128);
        g = clamp(factor * (g + shift - 128) + 128);
        b = clamp(factor * (b + shift - 128) + 128);
        if (settings.effect === "grayscale") {
            r = g = b = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        } else if (settings.effect === "sepia") {
            [r, g, b] = [
                0.393 * r + 0.769 * g + 0.189 * b,
                0.349 * r + 0.686 * g + 0.168 * b,
                0.272 * r + 0.534 * g + 0.131 * b
            ];
        } else if (settings.effect === "invert") {
            [r, g, b] = [255 - r, 255 - g, 255 - b];
        } else if (settings.effect === "posterize") {
            [r, g, b] = [r, g, b].map(value => Math.round(value / 85) * 85) as [
                number,
                number,
                number
            ];
        }
        if (strength) {
            const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            [r, g, b] = [r, g, b].map(
                (value, channel) =>
                    value * (1 - strength) +
                    ((luminance * tint[channel]!) / 255) * strength
            ) as [number, number, number];
        }
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = (data[i + 3]! * settings.opacity) / 100;
    }
}

/** Bound canvas allocation and reject fractional, empty, or excessive output sizes. */
export function validEditorSize(width: number, height: number): boolean {
    return (
        [width, height].every(
            n => Number.isSafeInteger(n) && n > 0 && n <= 16384
        ) && width * height <= 64_000_000
    );
}
