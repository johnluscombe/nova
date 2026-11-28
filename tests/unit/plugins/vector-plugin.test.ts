import { test, expect } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vector from "../../../src-electron/electron-assets/plugins/vector/index.ts";

test("vector rejects non-SVG content and oversized source files", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-vector-"));

    try {
        const file = path.join(directory, "test.svg");

        await writeFile(file, "not SVG");
        await expect(vector.open(file)).rejects.toThrow(
            /does not contain an SVG/
        );
        await writeFile(file, Buffer.alloc(16 * 1024 * 1024 + 1));
        await expect(vector.open(file)).rejects.toThrow(/under 16 MB/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("vector crops preserve the original SVG and never overwrite an existing product", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-vector-crop-"));
    const file = path.join(directory, "source.svg");
    const source =
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>';
    const selection = {
        left: 2,
        top: 1,
        width: 5,
        height: 4,
        sourceWidth: 20,
        sourceHeight: 10
    };

    try {
        await writeFile(file, "\ufeff" + source);
        expect((await vector.open(file)).previewDataUrl).toBe(
            `data:image/svg+xml;base64,${Buffer.from(source).toString("base64")}`
        );
        const cropped = await vector.crop(file, directory, selection);
        const { readFile } = await import("node:fs/promises");
        expect(await readFile(cropped, "utf8")).toContain('viewBox="2 1 5 4"');
        expect(await readFile(file, "utf8")).toBe("\ufeff" + source);
        await expect(vector.crop(file, directory, selection)).rejects.toThrow(
            /EEXIST/
        );
        await writeFile(file, Buffer.alloc(16 * 1024 * 1024 + 1));
        await expect(vector.crop(file, directory, selection)).rejects.toThrow(
            /under 16 MB/
        );
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
