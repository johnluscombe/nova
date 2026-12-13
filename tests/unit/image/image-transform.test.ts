import { test, expect, vi } from "vitest";
vi.mock("electron", () => ({ nativeImage: {} }));
import { transformBitmap } from "../../../src-electron/image-transform";
import { isStandardImage } from "../../../src/types/image-edit";

// Each pixel has a unique ID and alpha to detect lost channels or incorrect strides.
const pixels = Uint8Array.from([
    1, 0, 0, 255, 2, 0, 0, 128, 3, 0, 0, 64, 4, 0, 0, 0, 5, 0, 0, 255, 6, 0, 0,
    255
]);

test.each([
    ["rotate-right", [4, 1, 5, 2, 6, 3], 2, 3],
    ["rotate-left", [3, 6, 2, 5, 1, 4], 2, 3],
    ["flip-horizontal", [3, 2, 1, 6, 5, 4], 3, 2],
    ["flip-vertical", [4, 5, 6, 1, 2, 3], 3, 2]
] as const)(
    "%s preserves channels and maps a non-square source",
    (operation, ids, width, height) => {
        const result = transformBitmap(pixels, 3, 2, operation);
        expect([result.width, result.height]).toEqual([width, height]);
        expect([...result.data].filter((_, i) => i % 4 === 0)).toEqual(ids);
        for (let i = 0; i < ids.length; i++) {
            expect([...result.data.subarray(i * 4, i * 4 + 4)]).toEqual([
                ...pixels.subarray((ids[i]! - 1) * 4, ids[i]! * 4)
            ]);
        }
    }
);

test("ordinary editing excludes numerical rasters and scientific products", () => {
    const image = {
        name: "image",
        path: "/image.PNG",
        pluginId: "nova.raster",
        pluginName: "Raster"
    };
    expect(isStandardImage(image)).toBe(true);
    for (const extension of ["svg", "webp", "gif", "bmp", "avif", "ico"]) {
        expect(isStandardImage({ ...image, path: `/image.${extension}` })).toBe(
            true
        );
    }
    expect(isStandardImage({ ...image, path: "/video.webm" })).toBe(false);
    expect(isStandardImage({ ...image, path: "/image.tif" })).toBe(false);
    expect(isStandardImage({ ...image, imageTab: "Radar" })).toBe(false);
});
