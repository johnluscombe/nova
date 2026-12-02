import { test, expect, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DataImporter } from "../../../src-electron/data-import";
import type { ImagePlugins } from "../../../src-electron/image-plugins";
import {
    defaultImportConfiguration,
    isDataImportConfiguration,
    type DataImportRequest
} from "../../../src/types/data-import";

test("raw imports preserve ENVI pairs and allow installed specialized readers", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nova-import-detect-"));
    const native = vi.fn(async () => false);
    const importer = new DataImporter(
        path.join(root, "cache"),
        { hasSpecializedReader: native } as unknown as ImagePlugins,
        () => {}
    );
    try {
        const file = path.join(root, "data.bin");
        await writeFile(file, "raw bytes");
        expect(await importer.needsConfiguration(file)).toBe(true);
        await writeFile(file + ".hdr", "ENVI\nsamples=2");
        expect(await importer.needsConfiguration(file)).toBe(false);
        expect(
            await importer.needsConfiguration(path.join(root, "image.png"))
        ).toBe(false);
        expect(
            await importer.needsConfiguration(path.join(root, "array.npy"))
        ).toBe(true);
        native.mockResolvedValue(true);
        expect(
            await importer.needsConfiguration(path.join(root, "nisar.h5"))
        ).toBe(false);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("import questions validate settings, cancel workers, and rebuild descriptors from scenario settings", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nova-data-import-"));
    const requests: DataImportRequest[] = [];
    const inspect = vi.fn(
        async (
            _file: string,
            _configuration: unknown,
            _signal?: AbortSignal
        ) => ({ width: 3, height: 2 })
    );
    const importer = new DataImporter(
        path.join(root, "cache"),
        { inspectData: inspect } as unknown as ImagePlugins,
        request => requests.push(request)
    );
    const config = {
        ...defaultImportConfiguration(path.join(root, "source.npy")),
        format: "npy" as const,
        shape: [2, 3],
        indices: [0, 0],
        rowAxis: 0,
        columnAxis: 1
    };
    try {
        expect(isDataImportConfiguration(config)).toBe(true);
        expect(importer.initialBand(config)).toBeUndefined();
        expect(
            importer.initialBand({
                ...config,
                shape: [2, 3, 4],
                indices: [1, 0, 0],
                rowAxis: 1,
                columnAxis: 2
            })
        ).toBe(2);
        const response = importer.request(config.source);
        const id = requests[0]!.id;
        await expect(importer.inspect("stale")).rejects.toThrow(
            "no longer active"
        );
        await expect(
            importer.answer(id, { ...config, source: "/different.npy" })
        ).rejects.toThrow("Invalid data");
        await importer.answer(id, config);
        expect(await response).toEqual(config);
        expect(inspect).toHaveBeenCalledOnce();
        const descriptor = await importer.materialize(config);
        expect(JSON.parse(await readFile(descriptor, "utf8"))).toEqual(config);
        await rm(descriptor);
        expect(await importer.materialize(config)).toBe(descriptor);
        expect(JSON.parse(await readFile(descriptor, "utf8"))).toEqual(config);
        const cancelled = importer.request(config.source);
        await importer.inspect(requests[1]!.id);
        const signal = inspect.mock.calls.at(-1)![2] as AbortSignal;
        importer.cancel();
        expect(await cancelled).toBeNull();
        expect(signal.aborted).toBe(true);
    } finally {
        importer.cancel();
        await rm(root, { recursive: true, force: true });
    }
});

test("configuration rejects incompatible dimensions and invalid coordinate mappings", () => {
    const config = {
        ...defaultImportConfiguration("/source.npy"),
        shape: [2, 3],
        indices: [0, 0],
        rowAxis: 0,
        columnAxis: 1
    };
    for (const invalid of [
        { ...config, rowAxis: 1 },
        { ...config, indices: [2, 0] },
        { ...config, shape: [-1, 3] },
        { ...config, columnSpacing: 0 },
        { ...config, offset: -1 },
        { ...config, columnUnit: "arbitrary" }
    ]) {
        expect(isDataImportConfiguration(invalid)).toBe(false);
    }
});
