import { expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ decode: vi.fn(), encode: vi.fn() }));
vi.mock("../../../src-electron/electron-assets/standard-image", () => ({
    decodeStandardImage: mocks.decode
}));
vi.mock("electron", () => ({
    nativeImage: { createFromBitmap: mocks.encode }
}));
import { transformImage } from "../../../src-electron/image-transform";

test.each([
    ["rotate-right", "0 1 -1 0 2 0", 2, 3],
    ["rotate-left", "0 -1 1 0 0 3", 2, 3],
    ["flip-horizontal", "-1 0 0 1 3 0", 3, 2],
    ["flip-vertical", "1 0 0 -1 0 2", 3, 2]
] as const)(
    "%s writes an independent vector-preserving SVG",
    async (operation, matrix, width, height) => {
        const directory = await mkdtemp(
            path.join(tmpdir(), "nova-svg-transform-")
        );
        try {
            const source = path.join(directory, "source.svg");
            const original =
                '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"><rect width="3" height="2" fill="red"/></svg>';
            await writeFile(source, original);
            const outputDirectory = path.join(directory, "output");
            const { mkdir } = await import("node:fs/promises");
            await mkdir(outputDirectory);
            const output = await transformImage(
                source,
                outputDirectory,
                operation,
                3,
                2
            );
            const result = await readFile(output, "utf8");
            expect(result).toContain(`width="${width}" height="${height}"`);
            expect(result).toContain(`matrix(${matrix})`);
            expect(result).toContain(Buffer.from(original).toString("base64"));
            expect(await readFile(source, "utf8")).toBe(original);
            await expect(
                transformImage(source, outputDirectory, operation, 3, 2)
            ).rejects.toThrow(/EEXIST/);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    }
);

test("unsupported transforms, numerical sources and invalid SVG sizes cannot publish edits", async () => {
    await expect(
        transformImage("/source.png", "/out", "arbitrary" as never, 3, 2)
    ).rejects.toThrow("Unsupported image transformation");
    await expect(
        transformImage("/source.tif", "/out", "rotate-left", 3, 2)
    ).rejects.toThrow("supported standard image");
    const directory = await mkdtemp(path.join(tmpdir(), "nova-invalid-svg-"));
    try {
        const source = path.join(directory, "source.svg");
        await writeFile(source, "<svg/>");
        await expect(
            transformImage(source, directory, "rotate-left", 0, 2)
        ).rejects.toThrow("dimensions or source size");
        await writeFile(source, Buffer.alloc(16 * 1024 * 1024 + 1));
        await expect(
            transformImage(source, directory, "rotate-left", 3, 2)
        ).rejects.toThrow("dimensions or source size");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("raster transforms preserve alpha and produce a PNG without changing the source", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-png-transform-"));
    try {
        const source = path.join(directory, "source.jpg");
        await writeFile(source, "original jpeg");
        const pixels = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
        mocks.decode.mockResolvedValue({
            isEmpty: () => false,
            getSize: () => ({ width: 2, height: 1 }),
            toBitmap: () => pixels
        });
        mocks.encode.mockReturnValue({ toPNG: () => Buffer.from("new png") });
        const output = await transformImage(
            source,
            directory,
            "rotate-right",
            2,
            1
        );
        expect(output).toBe(path.join(directory, "source.png"));
        expect(mocks.encode).toHaveBeenLastCalledWith(pixels, {
            width: 1,
            height: 2
        });
        expect(await readFile(output, "utf8")).toBe("new png");
        expect(await readFile(source, "utf8")).toBe("original jpeg");
        mocks.decode.mockResolvedValueOnce({ isEmpty: () => true });
        await expect(
            transformImage(source, directory, "rotate-left", 2, 1)
        ).rejects.toThrow("Unable to decode");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
