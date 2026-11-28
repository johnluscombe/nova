// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { previewPixel } from "../../../src/utils/image-pixel";
import { previewSlice } from "../../../src/utils/image-slice";
import { previewRegionStatistics } from "../../../src/utils/region-statistics";
import { rasterizeSvg } from "../../../src/utils/image-export";
import { colorizePreview } from "../../../src/utils/color-scale";

const image = {
    name: "sample",
    path: "/sample",
    pluginId: "test",
    pluginName: "Test",
    previewDataUrl: "data:image/png;base64,eA=="
};
let size: { width: number; height: number };
let pixels: number[];
const decode = vi.fn();
const drawImage = vi.fn();
const putImageData = vi.fn();
const encode = vi.fn(() => "data:image/png;base64,eA==");
let context: CanvasRenderingContext2D | null;

beforeEach(() => {
    size = { width: 2, height: 2 };
    pixels = [
        0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 0, 255, 255, 255, 255
    ];
    decode.mockReset().mockResolvedValue(undefined);
    drawImage.mockClear();
    putImageData.mockClear();
    encode.mockReset().mockReturnValue("data:image/png;base64,eA==");
    vi.stubGlobal(
        "Image",
        class {
            src = "";
            naturalWidth = size.width;
            naturalHeight = size.height;
            decode = decode;
        }
    );
    context = {
        drawImage,
        putImageData,
        getImageData: (
            _x: number,
            _y: number,
            width: number,
            height: number
        ) => {
            const data = new Uint8ClampedArray(width * height * 4);
            for (let i = 0; i < data.length; i++) {
                data[i] = pixels[i % pixels.length]!;
            }
            return { data, width, height };
        }
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        () => context
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(
        encode
    );
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test("preview pixel maps full-resolution coordinates to one preview pixel", async () => {
    pixels = [255, 0, 0, 255];
    const result = await previewPixel({ ...image, width: 8, height: 8 }, 7, 7);
    expect(result.value).toBeCloseTo(54.213);
    expect(drawImage).toHaveBeenCalledWith(
        expect.anything(),
        1,
        1,
        1,
        1,
        0,
        0,
        1,
        1
    );
    pixels = [255, 255, 255, 0];
    expect((await previewPixel(image, 0, 0)).value).toBeNull();
});

test("preview pixels reject missing, invalid, or inaccessible samples", async () => {
    await expect(
        previewPixel({ ...image, previewDataUrl: "" }, 0, 0)
    ).rejects.toThrow(/no preview/);
    for (const [row, column] of [
        [-1, 0],
        [0, -1],
        [2, 0],
        [0, 2],
        [0.5, 0],
        [NaN, 0]
    ]) {
        await expect(previewPixel(image, row!, column!)).rejects.toThrow(
            /outside/
        );
    }
    context = null;
    await expect(previewPixel(image, 0, 0)).rejects.toThrow(/unavailable/);
});

test("preview slices label horizontal and vertical source positions and transparent gaps", async () => {
    pixels = [10, 10, 10, 255, 20, 20, 20, 0];
    const horizontal = await previewSlice(
        { ...image, width: 8, height: 4 },
        "horizontal",
        3
    );
    expect(horizontal.positionLabel).toBe("Column (pixel)");
    expect(horizontal.points[0]!.value).toBeCloseTo(10);
    expect(horizontal.points[1]).toEqual({ position: 4, value: null });
    const vertical = await previewSlice(image, "vertical", 1);
    expect(vertical.positionLabel).toBe("Row (pixel)");
    expect(vertical.points.map(point => point.position)).toEqual([0, 1]);
    size = { width: 3200, height: 2 };
    await previewSlice(image, "horizontal", 0);
    expect(drawImage.mock.calls.at(-1)!.slice(1)).toEqual([0, 0, 1600, 1]);
});

test("preview slice failures do not return fabricated data", async () => {
    await expect(
        previewSlice({ ...image, previewDataUrl: "" }, "horizontal", 0)
    ).rejects.toThrow(/no preview/);
    for (const index of [-1, 2, 0.5, Infinity]) {
        await expect(previewSlice(image, "vertical", index)).rejects.toThrow(
            /outside/
        );
    }
    context = null;
    await expect(previewSlice(image, "horizontal", 0)).rejects.toThrow(
        /unavailable/
    );
});

test("region statistics separate selected source pixels from whole-image percentiles", async () => {
    const whole = await previewRegionStatistics(image);
    expect(whole.sampleCount).toBe(3);
    expect(whole.statistics["50th percentile"]).toBeCloseTo(100);
    expect(whole.sampled).toBe(false);
    const region = await previewRegionStatistics(image, [
        { column: 0, row: 0 },
        { column: 1, row: 0 },
        { column: 1, row: 2 },
        { column: 0, row: 2 }
    ]);
    expect(region.sampleCount).toBe(1);
    expect(region.statistics["50th percentile"]).toBe(0);
    expect(region.wholeImageStatistics!["50th percentile"]).toBeCloseTo(100);
    pixels = [0, 0, 0, 0];
    size = { width: 3200, height: 2 };
    const empty = await previewRegionStatistics(image);
    expect(empty.sampled).toBe(true);
    expect(empty.sampleCount).toBe(0);
    expect(empty.statistics["99th percentile"]).toBeNull();
});

test("region sampling reports unavailable previews and canvases", async () => {
    await expect(
        previewRegionStatistics({ ...image, previewDataUrl: "" })
    ).rejects.toThrow(/no preview/);
    context = null;
    await expect(previewRegionStatistics(image)).rejects.toThrow(/unavailable/);
});

test("SVG exports and palette previews use intrinsic dimensions and preserve transparency", async () => {
    expect(await rasterizeSvg(image.previewDataUrl)).toBe(
        "data:image/png;base64,eA=="
    );
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0);
    await colorizePreview(image.previewDataUrl, {
        minimum: 0,
        maximum: 255,
        colors: ["#000000", "#ff0000"]
    });
    const data = putImageData.mock.calls[0]![0].data as Uint8ClampedArray;
    expect(Array.from(data.slice(4, 8))).toEqual([100, 0, 0, 255]);
    expect(data[11]).toBe(0);
});

test("exports and color previews surface decoding, canvas, and encoding failures", async () => {
    const scale = { minimum: 0, maximum: 255, colors: ["#000000", "#ffffff"] };
    decode.mockRejectedValueOnce(new Error("bad image"));
    await expect(rasterizeSvg("bad")).rejects.toThrow("bad image");
    for (const operation of [
        () => rasterizeSvg("source"),
        () => colorizePreview("source", scale)
    ]) {
        context = null;
        await expect(operation()).rejects.toThrow(/Unable/);
    }
    context = {} as CanvasRenderingContext2D;
    size.width = 0;
    await expect(rasterizeSvg("source")).rejects.toThrow(/Unable/);
    await expect(colorizePreview("source", scale)).rejects.toThrow(/Unable/);
    size.width = 2;
    context = {
        drawImage,
        getImageData: () => ({ data: new Uint8ClampedArray(16) }),
        putImageData
    } as unknown as CanvasRenderingContext2D;
    encode.mockReturnValue("data:,");
    await expect(rasterizeSvg("source")).rejects.toThrow(/dimensions/);
    await expect(colorizePreview("source", scale)).rejects.toThrow(
        /dimensions/
    );
});
