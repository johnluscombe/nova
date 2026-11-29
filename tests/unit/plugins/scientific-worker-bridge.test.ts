import { afterEach, expect, test, vi } from "vitest";

const processMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({
    execFile: Object.assign(() => {}, {
        [Symbol.for("nodejs.util.promisify.custom")]: (...args: unknown[]) =>
            processMock(...args)
    })
}));
import scientific from "../../../src-electron/electron-assets/scientific/index.ts";
import { defaultFormationSettings } from "../../../src-electron/electron-assets/scientific/types/formation.ts";
import { defaultSiddSettings } from "../../../src-electron/electron-assets/scientific/types/sidd.ts";

afterEach(() => processMock.mockReset());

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
    await scientific.formSicd(
        file,
        "/output.sicd",
        defaultFormationSettings,
        parameters
    );
    await scientific.createSidd(
        file,
        "/output.sidd",
        defaultSiddSettings,
        parameters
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
    expect(processMock.mock.calls[3]![1].slice(2)).toEqual([
        "--export",
        "/output.png",
        "real",
        JSON.stringify(scale)
    ]);
    expect(processMock.mock.calls[4]![1].slice(2)).toEqual([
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
