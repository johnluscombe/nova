import { test, expect, vi } from "vitest";
import {
    mkdtemp,
    writeFile,
    readFile,
    readdir,
    rm,
    link,
    mkdir
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { saveNumericalExport } from "../../../src-electron/numerical-export";

test("numerical exports are atomic, clean failures, and never replace source aliases", async () => {
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-numerical-test-")
    );
    try {
        const source = path.join(directory, "source.csv"),
            target = path.join(directory, "result.csv");
        await writeFile(source, "source values");
        await writeFile(target, "previous export");
        await expect(
            saveNumericalExport(
                source,
                async () => target,
                async temporary => {
                    await writeFile(temporary, "partial");
                    throw new Error("reader failed");
                }
            )
        ).rejects.toThrow("reader failed");
        expect(await readFile(target, "utf8")).toBe("previous export");
        expect(
            (await readdir(directory)).filter(file => file.startsWith(".nova-"))
        ).toEqual([]);
        await saveNumericalExport(
            source,
            async () => target,
            async temporary => {
                await writeFile(temporary, "new values");
            }
        );
        expect(await readFile(target, "utf8")).toBe("new values");
        const alias = path.join(directory, "alias.csv");
        await link(source, alias);
        await expect(
            saveNumericalExport(
                source,
                async () => alias,
                async () => {}
            )
        ).rejects.toThrow(/source product/);
        expect(await readFile(source, "utf8")).toBe("source values");
        const writer = vi.fn(async () => {});
        expect(
            await saveNumericalExport(source, async () => null, writer)
        ).toBeNull();
        expect(writer).not.toHaveBeenCalled();
        await expect(
            saveNumericalExport(
                source,
                async () => path.join(directory, "bad.png"),
                writer
            )
        ).rejects.toThrow(/npz or .csv/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("cancellation before commit cleans staging and leaves an existing destination unchanged", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-cancel-export-"));
    try {
        const source = path.join(directory, "source.nitf"),
            target = path.join(directory, "output.npz");
        await writeFile(source, "source");
        await writeFile(target, "existing");
        const controller = new AbortController();
        await expect(
            saveNumericalExport(
                source,
                async () => target,
                async temporary => {
                    await writeFile(temporary, "completed but not committed");
                    controller.abort();
                },
                controller.signal
            )
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(await readFile(target, "utf8")).toBe("existing");
        expect(
            (await readdir(directory)).filter(file => file.startsWith(".nova-"))
        ).toEqual([]);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("exports reject the original source and non-file outputs, and support new destinations", async () => {
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-export-boundaries-")
    );
    try {
        const source = path.join(directory, "source.csv");
        await writeFile(source, "original");
        await expect(
            saveNumericalExport(
                source,
                async () => source,
                async () => {}
            )
        ).rejects.toThrow("must not replace");
        await expect(
            saveNumericalExport(
                source,
                async () => path.join(directory, "folder.npz"),
                async temporary => {
                    await mkdir(temporary);
                }
            )
        ).rejects.toThrow("did not produce");
        const destination = path.join(directory, "new");
        await saveNumericalExport(
            source,
            async () => destination,
            async temporary => {
                await writeFile(temporary, "values");
            }
        );
        expect(await readFile(destination + ".npz", "utf8")).toBe("values");
        await writeFile(path.join(directory, "not-directory"), "file");
        await expect(
            saveNumericalExport(
                source,
                async () => path.join(directory, "not-directory", "output.npz"),
                async () => {}
            )
        ).rejects.toMatchObject({ code: "ENOTDIR" });
        expect(
            (await readdir(directory)).some(file => file.startsWith(".nova-"))
        ).toBe(false);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
