import { test, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ImagePlugins } from "../../../src-electron/image-plugins";

/** Exercise real manifest discovery and toolkit initialization for every bundled family. */
test("scientific families load independently with contextual tabs and selective processing handlers", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-families-"));
    try {
        const host = new ImagePlugins(
            directory,
            path.resolve("src-electron/electron-assets/plugins")
        );
        const status = await host.reload();
        expect(status.errors).toEqual([]);
        const families = status.plugins.filter(plugin => plugin.imageTab);
        expect(families).toHaveLength(6);
        expect(new Set(families.map(plugin => plugin.id)).size).toBe(6);
        expect(families.map(plugin => plugin.id).sort()).toEqual([
            "nova.capella",
            "nova.cphd",
            "nova.crsd",
            "nova.sicd",
            "nova.sidd",
            "nova.uavsar"
        ]);
        const extended = new ImagePlugins(
            path.resolve("plugins"),
            path.resolve("src-electron/electron-assets/plugins")
        );
        const extendedStatus = await extended.reload();
        expect(extendedStatus.errors).toEqual([]);
        expect(
            extendedStatus.plugins.filter(plugin => plugin.imageTab)
        ).toHaveLength(14);
        expect(
            extendedStatus.plugins.find(plugin => plugin.id === "nova.nisar")
                ?.imageTab
        ).toBe("NISAR");
        expect(
            extendedStatus.plugins.find(plugin => plugin.id === "nova.terrasar")
                ?.imageTab
        ).toBe("TerraSAR-X");
        expect(
            status.plugins.some(plugin => plugin.name === "Scientific Imagery")
        ).toBe(false);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

/** Dev main bundles and installed assets do not necessarily share a directory. */
test("family toolkit resolves from the configured assets directory instead of the main bundle", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-relocated-assets-")
    );
    try {
        const assets = path.join(directory, "relocated assets");
        const plugins = path.join(assets, "plugins");
        const family = path.join(plugins, "family");
        await mkdir(family, { recursive: true });
        await mkdir(path.join(assets, "scientific"));
        await writeFile(
            path.join(assets, "scientific/family.ts"),
            'export const marker = "relocated toolkit";'
        );
        await writeFile(
            path.join(family, "plugin.json"),
            JSON.stringify({
                apiVersion: 1,
                id: "example.family",
                name: "Family",
                main: "index.ts",
                extensions: ["test"],
                imageTab: "Family"
            })
        );
        await writeFile(
            path.join(family, "index.ts"),
            `export default {
            async initialize(context) {
                const toolkit = await import(context.scientific.module);
                if (toolkit.marker !== "relocated toolkit") throw new Error("Wrong toolkit path");
            },
            open() { return { width: 1, height: 1 }; }
        };`
        );
        const host = new ImagePlugins(
            path.join(directory, "user-plugins"),
            plugins
        );
        const status = await host.reload();
        expect(status.errors).toEqual([]);
        expect((await host.open("image.test")).pluginId).toBe("example.family");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

/** A cold Node process must discover Raster without loading or downloading Electron. */
test("raster discovery does not load the Electron runtime", () => {
    const module = pathToFileURL(
        path.resolve("src-electron/electron-assets/plugins/raster/index.ts")
    ).href;
    execFileSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `
        import { registerHooks } from 'node:module';
        import assert from 'node:assert/strict';
        registerHooks({ resolve(specifier, context, nextResolve) {
            if (specifier === 'electron') throw new Error('Discovery must not load Electron');
            return nextResolve(specifier, context);
        }});
        const { default: raster } = await import(${JSON.stringify(module)});
        assert.equal(typeof raster.open, 'function');
        assert.equal(typeof raster.crop, 'function');
    `
        ],
        { timeout: 5000, stdio: "pipe" }
    );
});
