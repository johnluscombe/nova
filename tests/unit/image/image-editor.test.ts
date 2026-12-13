import { expect, test } from "vitest";
import {
    adjustPixels,
    defaultAdjustments,
    validEditorSize
} from "../../../src/utils/image-editor";

/**
 * Run color math on a single unpremultiplied pixel for deterministic
 * assertions.
 *
 * @param input - Original value or source data to inspect.
 * @param changes - Changes used by pixel.
 * @returns Execution result for color math on a single unpremultiplied pixel
 * for deterministic assertions.
 */
function pixel(
    input: number[],
    changes: Partial<ReturnType<typeof defaultAdjustments>> = {}
) {
    const data = new Uint8ClampedArray(input);
    adjustPixels(data, { ...defaultAdjustments(), ...changes });
    return [...data];
}

test("neutral settings preserve RGBA and opacity composes with existing transparency", () => {
    expect(pixel([10, 150, 240, 128])).toEqual([10, 150, 240, 128]);
    expect(pixel([10, 150, 240, 128], { opacity: 50 })).toEqual([
        10, 150, 240, 64
    ]);
    expect(pixel([10, 150, 240, 0], { effect: "invert" })[3]).toBe(0);
});

test("brightness, contrast and tint operate independently and clamp safely", () => {
    expect(pixel([0, 100, 255, 255], { brightness: 100 })).toEqual([
        255, 255, 255, 255
    ]);
    expect(pixel([0, 100, 255, 255], { brightness: -100 })).toEqual([
        0, 0, 0, 255
    ]);
    expect(pixel([0, 100, 255, 255], { contrast: -100 })).toEqual([
        128, 128, 128, 255
    ]);
    expect(
        pixel([255, 255, 255, 255], {
            recolor: "#ff0000",
            recolorStrength: 100
        })
    ).toEqual([255, 0, 0, 255]);
});

test("background removal matches original colors with tolerance and preserves other alpha", () => {
    expect(
        pixel([255, 255, 255, 255], { removeBackground: true, tolerance: 0 })[3]
    ).toBe(0);
    expect(
        pixel([250, 250, 250, 255], { removeBackground: true, tolerance: 2 })[3]
    ).toBe(0);
    expect(pixel([255, 0, 0, 128], { removeBackground: true })[3]).toBe(128);
});

test("artistic presets produce expected pixel values", () => {
    expect(pixel([10, 20, 30, 255], { effect: "invert" })).toEqual([
        245, 235, 225, 255
    ]);
    expect(pixel([255, 0, 0, 255], { effect: "grayscale" })).toEqual([
        54, 54, 54, 255
    ]);
    expect(pixel([100, 100, 100, 255], { effect: "sepia" })).toEqual([
        135, 120, 94, 255
    ]);
    expect(pixel([10, 90, 240, 255], { effect: "posterize" })).toEqual([
        0, 85, 255, 255
    ]);
});

test("resize bounds permit upscaling but reject invalid or excessive canvas allocation", () => {
    expect(validEditorSize(4000, 8000)).toBe(true);
    expect(validEditorSize(8000, 8000)).toBe(true);
    for (const [w, h] of [
        [0, 10],
        [10, -1],
        [1.5, 10],
        [NaN, 10],
        [17000, 1],
        [9000, 9000],
        [Infinity, 1]
    ]) {
        expect(validEditorSize(w!, h!)).toBe(false);
    }
});
