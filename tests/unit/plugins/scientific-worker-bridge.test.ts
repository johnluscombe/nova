import { afterEach, expect, test, vi } from "vitest";

const processMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({
    execFile: Object.assign(() => {}, {
        [Symbol.for("nodejs.util.promisify.custom")]: (...args: unknown[]) =>
            processMock(...args)
    })
}));
import * as runtime from "../../../src-electron/electron-assets/scientific/backend/python-runtime";
import { identifyScientificImage } from "../../../src-electron/electron-assets/scientific/index";
import scientific from "../../../src-electron/electron-assets/scientific/index.ts";

afterEach(() => {
    processMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

test("plugin operations preserve shell-free worker arguments and processing timeouts", async () => {
    const file = '/data/source "quoted" $(literal).sicd';
    const parameters = { python: "/venv/python" };
    const selection = {
        left: 1,
        top: 2,
        width: 3,
        height: 4,
        sourceWidth: 10,
        sourceHeight: 10
    };
    const scale = { minimum: 0, maximum: 100, colors: ["#000000", "#ffffff"] };
    processMock.mockResolvedValue({
        stdout: JSON.stringify({ path: "/crop.sicd" })
    });
    expect(await scientific.crop(file, "/output", selection, parameters)).toBe(
        "/crop.sicd"
    );
    await scientific.exportImage(
        file,
        "/output.png",
        parameters,
        "real",
        scale
    );
    await scientific.exportImage(
        file,
        "/output.png",
        parameters,
        undefined,
        undefined
    );
    for (const call of processMock.mock.calls) {
        expect(call[0]).toBe("/venv/python");
        expect(call[1][1]).toBe(file);
        expect(call[2]).toMatchObject({ timeout: 600_000, windowsHide: true });
        expect(call[2].shell).toBeUndefined();
    }
    expect(processMock.mock.calls[0]![1].slice(2)).toEqual([
        "--crop",
        "/output",
        JSON.stringify(selection)
    ]);
    expect(processMock.mock.calls[1]![1].slice(2)).toEqual([
        "--export",
        "/output.png",
        "real",
        JSON.stringify(scale)
    ]);
    expect(processMock.mock.calls[2]![1].slice(2)).toEqual([
        "--export",
        "/output.png",
        "amplitude"
    ]);
});

test("plugin source reads use the configured interpreter and return parsed sample data", async () => {
    const result = { points: [], value: 3, statistics: {} };
    processMock.mockResolvedValue({ stdout: JSON.stringify(result) });
    const parameters = { python: "/venv/python" };
    expect(
        await scientific.readSlice("source", "vertical", 4, parameters, "real")
    ).toEqual(result);
    expect(
        await scientific.readPixel("source", 2, 3, parameters, "power", 50)
    ).toEqual(result);
    expect(
        await scientific.readRegion(
            "source",
            [
                { row: 0, column: 0 },
                { row: 1, column: 0 },
                { row: 1, column: 1 }
            ],
            parameters,
            "amplitude",
            50
        )
    ).toEqual(result);
    processMock.mockResolvedValue({
        stdout: JSON.stringify({
            width: 2,
            height: 3,
            previewDataUrl: "data:image/png;base64,eA=="
        })
    });
    expect(await scientific.open("source", parameters)).toMatchObject({
        width: 2,
        height: 3
    });
    expect(
        processMock.mock.calls.every(call => call[2].timeout === 120_000)
    ).toBe(true);
});

test("raw metadata and identification use the worker without requesting preview pixels", async () => {
    processMock.mockResolvedValueOnce({
        stdout: JSON.stringify({ format: "xml", content: "<Metadata />" })
    });
    await expect(
        scientific.readMetadata("source.sicd", { python: "/venv/python" })
    ).resolves.toEqual({ format: "xml", content: "<Metadata />" });
    expect(processMock.mock.calls[0]![1].at(-1)).toBe("--metadata");
    processMock.mockResolvedValueOnce({ stdout: JSON.stringify("sicd") });
    await expect(
        identifyScientificImage("source.sicd", { python: "/venv/python" })
    ).resolves.toBe("sicd");
    expect(processMock.mock.calls[1]![1].at(-1)).toBe("--identify");
});

test("private workers discard ambient Python paths and reject invalid bands before spawning", async () => {
    vi.spyOn(runtime, "resolvePythonRuntime").mockReturnValue({
        python: "/private/python",
        bundled: true
    });
    vi.stubEnv("PYTHONHOME", "/untrusted/home");
    vi.stubEnv("PYTHONPATH", "/untrusted/modules");
    processMock.mockResolvedValue({
        stdout: JSON.stringify({
            width: 2,
            height: 2,
            previewDataUrl: "data:image/png;base64,AA=="
        })
    });
    await scientific.open("source.tif", {});
    const environment = processMock.mock.calls[0]![2].env;
    expect(environment.PYTHONHOME).toBeUndefined();
    expect(environment.PYTHONPATH).toBeUndefined();
    expect(environment.PYTHONNOUSERSITE).toBe("1");
    expect(environment.MPLCONFIGDIR).toContain("nova-matplotlib");
    processMock.mockClear();
    for (const rasterBand of [0, -1, 1.5, "1"]) {
        await expect(
            scientific.open("source.tif", { rasterBand })
        ).rejects.toThrow("band must be a positive integer");
    }
    expect(processMock).not.toHaveBeenCalled();
});
