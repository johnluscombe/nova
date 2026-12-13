import assert from "node:assert/strict";
import {
    mkdtemp,
    rm,
    writeFile,
    copyFile,
    readFile,
    readdir,
    truncate
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import { ProcessingChains } from "../../../src-electron/processing-chains";

test("product chains persist independently and follow saved copies", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-chains-"));
    try {
        const registry = path.join(directory, "registry");
        const original = path.join(directory, "result.sidd");
        const preview = path.join(directory, "projected.png");
        await writeFile(original, "native product");
        await writeFile(preview, "preview");
        const chain = {
            title: "SIDD creation",
            products: [
                {
                    id: "projected",
                    title: "Projection",
                    path: preview,
                    previewDataUrl: "data:image/png;base64,AA=="
                },
                {
                    id: "final",
                    title: "SIDD",
                    path: original,
                    previewDataUrl: "data:image/png;base64,AA=="
                }
            ]
        };
        await new ProcessingChains(registry).register(chain);
        const restored = new ProcessingChains(registry);
        assert.deepEqual(await restored.read(original), chain);
        assert.deepEqual(await restored.read(preview), chain);
        const saved = path.join(directory, "saved.sidd");
        await copyFile(original, saved);
        await restored.copy(original, saved);
        assert.equal(
            (await new ProcessingChains(registry).read(saved))?.products.at(-1)
                ?.path,
            saved
        );
        assert.equal(
            (await restored.read(original))?.products.at(-1)?.path,
            original
        );
        await writeFile(saved, "externally replaced product");
        assert.equal(await restored.read(saved), undefined);
        const unrelated = path.join(directory, "ordinary.png");
        await writeFile(unrelated, "ordinary image");
        await restored.copy(unrelated, original);
        assert.equal(await restored.read(original), undefined);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("corrupt, oversized and unrelated processing records never prevent opening a product", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-invalid-chain-"));
    try {
        const registry = path.join(directory, "registry");
        const source = path.join(directory, "source.sidd");
        await writeFile(source, "source");
        const chains = new ProcessingChains(registry);
        await chains.register({
            title: "History",
            products: [
                {
                    id: "final",
                    title: "Result",
                    path: source,
                    previewDataUrl: "data:image/png;base64,AA=="
                }
            ]
        });
        const entries = await readdir(registry);
        const recordPath = path.join(
            registry,
            entries.find(entry => !entry.endsWith(".chain.json"))!
        );
        const chainPath = path.join(
            registry,
            entries.find(entry => entry.endsWith(".chain.json"))!
        );
        const original = JSON.parse(await readFile(recordPath, "utf8"));
        for (const changes of [
            { id: "../escape.json" },
            { id: null },
            { source: null },
            { source: "/unrelated.sidd" }
        ]) {
            await writeFile(
                recordPath,
                JSON.stringify({ ...original, ...changes })
            );
            assert.equal(await chains.read(source), undefined);
        }
        await writeFile(recordPath, " ".repeat(4097));
        assert.equal(await chains.read(source), undefined);
        await writeFile(recordPath, JSON.stringify(original));
        await truncate(chainPath, 12_000_001);
        assert.equal(await chains.read(source), undefined);
        await writeFile(chainPath, "invalid JSON");
        assert.equal(await chains.read(source), undefined);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
