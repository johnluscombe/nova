import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect } from "vitest";
import {
    applicationBundle,
    bundleRequirements,
    copyBundledPlugins,
    ngaReaderDirectory
} from "../../../scripts/application-bundle";
import { ImagePlugins } from "../../../src-electron/image-plugins";

test("build editions are explicit and only NGA adds reader requirements", () => {
    expect(applicationBundle("base")).toBe("base");
    expect(applicationBundle("nga")).toBe("nga");
    expect(() => applicationBundle("ngaa")).toThrow(
        "Unknown Nova Imagery bundle"
    );
    expect(bundleRequirements("/nova", "base")).toEqual([]);
    expect(bundleRequirements("/nova", "nga")).toEqual([
        path.join(ngaReaderDirectory("/nova"), "requirements.txt")
    ]);
});

test("NGA packaging uses the vendored compiled reader, discovers it normally, and preserves standalone defaults", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-bundle-"));
    const root = path.resolve(".");
    const original = await readFile(
        path.join(ngaReaderDirectory(root), "plugin.json"),
        "utf8"
    );
    try {
        const base = path.join(directory, "base");
        await copyBundledPlugins(base, root, "base");
        await expect(
            readFile(
                path.join(
                    base,
                    "electron-assets/plugins/nga-imagery-reader/plugin.json"
                )
            )
        ).rejects.toMatchObject({ code: "ENOENT" });
        const app = path.join(directory, "nga-app");
        await copyBundledPlugins(app, root, "nga");
        const plugin = path.join(
            app,
            "electron-assets/plugins/nga-imagery-reader"
        );
        const manifest = JSON.parse(
            await readFile(path.join(plugin, "plugin.json"), "utf8")
        );
        expect(manifest.parameters).toMatchObject({
            python: "auto",
            managedDependencies: false
        });
        expect(await readFile(path.join(plugin, manifest.main), "utf8")).toBe(
            await readFile(
                path.join(ngaReaderDirectory(root), manifest.main),
                "utf8"
            )
        );
        expect(
            await readFile(path.join(plugin, "backend/runtime.py"), "utf8")
        ).toContain("--provider-directory");
        const host = new ImagePlugins(
            path.join(directory, "user-plugins"),
            path.dirname(plugin)
        );
        const status = await host.reload();
        expect(status.errors).toEqual([]);
        expect(status.plugins.map(item => item.id)).toEqual([
            "nova.nga-imagery-reader"
        ]);
        expect(
            host.filters.some(filter => filter.extensions.includes("cphd"))
        ).toBe(true);
        expect(
            await readFile(
                path.join(ngaReaderDirectory(root), "plugin.json"),
                "utf8"
            )
        ).toBe(original);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("a mismatched vendor package fails the bundle instead of shipping the wrong reader", async () => {
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-bundle-invalid-")
    );
    try {
        const reader = ngaReaderDirectory(directory);
        await mkdir(reader, { recursive: true });
        await writeFile(
            path.join(reader, "plugin.json"),
            JSON.stringify({ id: "different", apiVersion: 1 })
        );
        await expect(
            copyBundledPlugins(path.join(directory, "app"), directory, "nga")
        ).rejects.toThrow("Expected the vendored NGA");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
