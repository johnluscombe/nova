import { test, expect, vi, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const nativeImageMock = vi.hoisted(() => ({
    createFromBuffer: vi.fn<(buffer: Buffer) => NativeImage>()
}));

const workerMock = vi.hoisted(() => ({
    open: vi.fn(),
    crop: vi.fn(),
    slice: vi.fn(),
    pixel: vi.fn(),
    region: vi.fn(),
    export: vi.fn()
}));
vi.mock(
    "../../src-electron/electron-assets/plugins/scientific-imagery/index.ts",
    () => ({
        openScientificImage: workerMock.open,
        cropImage: workerMock.crop,
        readImageSlice: workerMock.slice,
        readImagePixel: workerMock.pixel,
        readImageRegion: workerMock.region,
        default: { exportImage: workerMock.export }
    })
);

vi.mock("electron", () => ({ nativeImage: nativeImageMock }));
import type { NativeImage } from "electron";

import raster from "../../src-electron/electron-assets/plugins/raster/index.ts";

afterEach(() => vi.clearAllMocks());
test("raster limits preview width while preserving source dimensions and rejects decode failures", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-raster-"));

    try {
        const file = path.join(directory, "image.png");

        await writeFile(file, "fixture bytes");

        const resize = vi.fn(() => ({ toPNG: () => Buffer.from("preview") }));

        nativeImageMock.createFromBuffer.mockReturnValue({
            isEmpty: () => false,
            getSize: () => ({ width: 4096, height: 2048 }),
            resize
        } as unknown as NativeImage);
        expect(await raster.open(file)).toEqual({
            width: 4096,
            height: 2048,
            supportsSourcePixels: false,
            supportsSourceSlices: false,
            supportsSourceRegions: false,
            previewDataUrl: `data:image/png;base64,${Buffer.from("preview").toString("base64")}`
        });
        expect(resize).toHaveBeenCalledWith({ width: 1600 });
        nativeImageMock.createFromBuffer.mockReturnValue({
            isEmpty: () => true
        } as NativeImage);
        await expect(raster.open(file)).rejects.toThrow(/Unable to decode/);
        await expect(
            raster.open(path.join(directory, "missing.png"))
        ).rejects.toThrow();
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("TIFF delegates to the numerical worker without decoding or reducing source values in Electron", async () => {
    const parameters = { python: "/venv/python", maxTiffPixels: 0 };
    const colorScale = {
        minimum: 0,
        maximum: 65535,
        colors: ["#000000", "#ffffff"]
    };
    const source = {
        width: 8,
        height: 4,
        metadata: { Format: "TIFF" },
        statistics: { "100th percentile": 65535 },
        supportsSourceColorScale: true
    };
    const selection = {
        left: 0,
        top: 0,
        width: 4,
        height: 4,
        sourceWidth: 8,
        sourceHeight: 4
    };
    const polygon = [
        { row: 0, column: 0 },
        { row: 0, column: 8 },
        { row: 4, column: 8 }
    ];

    workerMock.open.mockResolvedValue(source);
    expect(
        await raster.open("image.TIFF", parameters, undefined, colorScale)
    ).toBe(source);
    expect(workerMock.open).toHaveBeenCalledWith(
        "image.TIFF",
        parameters,
        undefined,
        undefined,
        colorScale
    );
    await raster.readPixel("image.tif", 2, 3, parameters);
    expect(workerMock.pixel).toHaveBeenCalledWith(
        "image.tif",
        2,
        3,
        parameters,
        undefined,
        undefined,
        undefined
    );
    await raster.readSlice("image.tif", "horizontal", 2, parameters);
    expect(workerMock.slice).toHaveBeenCalledWith(
        "image.tif",
        "horizontal",
        2,
        parameters,
        undefined,
        undefined
    );
    await raster.readRegion("image.tif", polygon, parameters);
    expect(workerMock.region).toHaveBeenCalledWith(
        "image.tif",
        polygon,
        parameters,
        undefined,
        undefined,
        undefined
    );
    await raster.crop("image.tif", "/output", selection, parameters);
    expect(workerMock.crop).toHaveBeenCalledWith(
        "image.tif",
        "/output",
        selection,
        parameters
    );
    expect(nativeImageMock.createFromBuffer).not.toHaveBeenCalled();
});
