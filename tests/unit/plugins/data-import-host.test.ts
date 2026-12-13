import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const runtime = vi.hoisted(() => ({ run: vi.fn(), forPlugin: vi.fn() }));
vi.mock("../../../src-electron/plugin-python", () => ({
    PluginPythonService: class {
        forPlugin(...args: unknown[]) {
            runtime.forPlugin(...args);
            return { run: runtime.run };
        }
    }
}));
import { ImagePlugins } from "../../../src-electron/image-plugins";

let directory: string;
afterEach(async () => {
    if (directory) {
        await rm(directory, { recursive: true, force: true });
    }
    vi.clearAllMocks();
});

/**
 * Discover a minimal real manifest while keeping the Python process
 * controllable.
 *
 * @returns Discover a minimal real manifest while keeping the Python process
 * controllable.
 */
async function fixture() {
    directory = await mkdtemp(path.join(tmpdir(), "nova-import-host-"));
    const bundled = path.join(directory, "bundled");
    const raster = path.join(bundled, "raster");
    await mkdir(raster, { recursive: true });
    await writeFile(
        path.join(raster, "plugin.json"),
        JSON.stringify({
            apiVersion: 1,
            id: "nova.raster",
            name: "Raster",
            main: "index.ts",
            extensions: ["npy", "h5"],
            parameters: { python: "/selected/python" }
        })
    );
    await writeFile(
        path.join(raster, "index.ts"),
        "export default { open() { return { width: 2, height: 3 }; }, canOpen() { return true; } };"
    );
    const host = new ImagePlugins(path.join(directory, "user"), bundled);
    expect((await host.reload()).errors).toEqual([]);
    return { host, bundled };
}

test("the inspector uses Raster's interpreter and passes bounded, isolated worker requests", async () => {
    const { host, bundled } = await fixture();
    const controller = new AbortController();
    runtime.run.mockResolvedValue({ stdout: '{"datasets":[]}' });
    expect(
        await host.inspectData("/source.npy", { rowAxis: 1 }, controller.signal)
    ).toEqual({ datasets: [] });
    expect(runtime.forPlugin).toHaveBeenLastCalledWith(
        "nova.raster",
        path.join(bundled, "raster"),
        { python: "/selected/python" }
    );
    expect(runtime.run).toHaveBeenLastCalledWith(
        "backend/data_import_worker.py",
        [
            path.resolve(bundled, "../scientific/backend"),
            "/source.npy",
            '{"rowAxis":1}'
        ],
        {
            timeout: 120000,
            maxBuffer: 8 * 1024 * 1024,
            signal: controller.signal
        }
    );
    await host.inspectData("/source.npy");
    expect(runtime.run.mock.calls.at(-1)![1][2]).toBe("null");
    expect(runtime.run.mock.calls.at(-1)![2]).not.toHaveProperty("signal");
});

test("inspection exposes the last bounded diagnostic and distinguishes cancellation", async () => {
    const { host } = await fixture();
    runtime.run.mockRejectedValueOnce(
        Object.assign(new Error("process failed"), {
            stderr: "warning\r\nactual failure\r\n"
        })
    );
    await expect(host.inspectData("/source.npy")).rejects.toThrow(
        /^actual failure$/
    );
    runtime.run.mockRejectedValueOnce(
        Object.assign(new Error("failed"), { stderr: "x".repeat(3000) })
    );
    await expect(host.inspectData("/source.npy")).rejects.toThrow(
        "x".repeat(2000)
    );
    runtime.run.mockRejectedValueOnce("unknown failure");
    await expect(host.inspectData("/source.npy")).rejects.toThrow(
        "Unable to inspect the source data"
    );
    runtime.run.mockResolvedValueOnce({ stdout: "invalid JSON" });
    await expect(host.inspectData("/source.npy")).rejects.toThrow();
    const controller = new AbortController();
    controller.abort();
    runtime.run.mockRejectedValueOnce(new Error("terminated"));
    await expect(
        host.inspectData("/source.npy", undefined, controller.signal)
    ).rejects.toThrow("Data import cancelled");
});

test("missing bundled services fail clearly and native probes cannot block generic imports", async () => {
    const { host, bundled } = await fixture();
    await expect(
        new ImagePlugins(directory).inspectData("/source.npy")
    ).rejects.toThrow("unavailable");
    const userRaster = new ImagePlugins(bundled);
    await userRaster.reload();
    await expect(userRaster.inspectData("/source.npy")).rejects.toThrow(
        "unavailable"
    );
    expect(await host.hasSpecializedReader("/source.h5")).toBe(false);
    const native = path.join(directory, "user", "native");
    await mkdir(native);
    await writeFile(
        path.join(native, "plugin.json"),
        JSON.stringify({
            apiVersion: 1,
            id: "native",
            name: "Native",
            main: "index.ts",
            extensions: ["h5"]
        })
    );
    await writeFile(
        path.join(native, "index.ts"),
        'export default { open() { return { width: 2, height: 3 }; }, canOpen(file) { if (file.includes("invalid")) throw new Error("unrecognized source"); return file.includes("native"); } };'
    );
    await host.reload();
    expect(await host.hasSpecializedReader("/native.H5")).toBe(true);
    expect(await host.hasSpecializedReader("/plain.h5")).toBe(false);
    expect(await host.hasSpecializedReader("/invalid.h5")).toBe(false);
    expect(await host.hasSpecializedReader("/native.csv")).toBe(false);
});
