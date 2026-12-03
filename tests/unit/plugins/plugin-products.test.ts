import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PluginProductStore } from "../../../src-electron/plugin-products";

test("working products get unique paths and survive action completion", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nova-products-"));
    try {
        const store = new PluginProductStore(root);
        const first = await store.allocate("formed.sicd");
        const second = await store.allocate("formed.sicd");
        assert.notEqual(first, second);
        await writeFile(first, "completed NITF");
        await writeFile(second, "partial output");
        await store.finish([first]);
        assert.equal(await readFile(first, "utf8"), "completed NITF");
        await assert.rejects(stat(path.dirname(second)), { code: "ENOENT" });
        // A later action must not delete products referenced by saved workspaces.
        await store.finish([]);
        assert.equal(await readFile(first, "utf8"), "completed NITF");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("failed actions clean up partial outputs and reject unsafe filenames", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nova-products-"));
    try {
        const store = new PluginProductStore(root);
        for (const filename of [
            "",
            "..",
            "../outside.sicd",
            "nested/file.sicd",
            "nested\\file.sicd",
            "nul\0.sicd"
        ]) {
            await assert.rejects(store.allocate(filename), /plain filename/);
        }
        const file = await store.allocate("failed.sidd");
        await writeFile(file, "partial");
        await store.finish([]);
        await assert.rejects(stat(path.dirname(file)), { code: "ENOENT" });
        const absent = await store.allocate("missing.sidd");
        await store.finish([absent]);
        await assert.rejects(stat(path.dirname(absent)), { code: "ENOENT" });
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
