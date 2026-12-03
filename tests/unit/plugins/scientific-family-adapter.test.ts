import { expect, test, vi } from "vitest";
const runtime = vi.hoisted(() => ({
    identify: vi.fn(),
    shared: {
        open: vi.fn(),
        readMetadata: vi.fn(),
        exportNumerical: vi.fn(),
        exportImage: vi.fn(),
        crop: vi.fn(),
        readPixel: vi.fn(),
        readSlice: vi.fn(),
        readRegion: vi.fn()
    }
}));
vi.mock("../../../src-electron/electron-assets/scientific/index.ts", () => ({
    default: runtime.shared,
    identifyScientificImage: runtime.identify
}));
import { createScientificPlugin } from "../../../src-electron/electron-assets/scientific/family";
import {
    object,
    number,
    spacing,
    dimensions
} from "../../../src-electron/electron-assets/scientific/metadata-axes";

test("family adapters isolate provider directories and preserve image capability precedence", async () => {
    runtime.shared.open.mockResolvedValue({ width: 3, height: 2 });
    const uninitialized = createScientificPlugin("family");
    expect((await uninitialized.open!("source", {})).supportsCrop).toBe(false);
    expect(runtime.shared.open.mock.calls.at(-1)![1]).toEqual({});
    const plugin = createScientificPlugin("family", "Measurement", {
        supportsCrop: true
    });
    await plugin.initialize!({ directory: "/plugins/family" } as never);
    runtime.identify
        .mockResolvedValueOnce("family")
        .mockResolvedValueOnce("another");
    expect(
        await plugin.canOpen!("source", {
            scientificProviderDirectory: "/wrong"
        })
    ).toBe(true);
    expect(runtime.identify).toHaveBeenLastCalledWith("source", {
        scientificProviderDirectory: "/plugins/family"
    });
    expect(await plugin.canOpen!("source", {})).toBe(false);
    const progress = vi.fn();
    expect(
        await plugin.open!("source", {}, "real", undefined, progress)
    ).toMatchObject({ supportsCrop: true, sourceSelectorLabel: "Measurement" });
    expect(runtime.shared.open).toHaveBeenLastCalledWith(
        "source",
        { scientificProviderDirectory: "/plugins/family" },
        "real",
        undefined,
        progress
    );
    runtime.shared.open.mockResolvedValueOnce({ supportsCrop: false });
    expect((await plugin.open!("source", {})).supportsCrop).toBe(false);
});

test("every source operation retains its arguments and uses the installed provider", async () => {
    const plugin = createScientificPlugin("family");
    await plugin.initialize!({ directory: "/plugins/family" } as never);
    const parameters = {
        scientificProviderDirectory: "/plugins/family",
        maxTiffPixels: 100
    };
    const supplied = { maxTiffPixels: 100 };
    const polygon = [
        { row: 0, column: 0 },
        { row: 1, column: 0 },
        { row: 1, column: 2 }
    ];
    const selection = {
        left: 0,
        top: 0,
        width: 2,
        height: 1,
        sourceWidth: 3,
        sourceHeight: 2
    };
    await plugin.readMetadata!("source", supplied);
    expect(runtime.shared.readMetadata).toHaveBeenLastCalledWith(
        "source",
        parameters
    );
    const options = { scaling: "real" as const };
    await plugin.exportNumerical!("source", "out", options, supplied);
    expect(runtime.shared.exportNumerical).toHaveBeenLastCalledWith(
        "source",
        "out",
        options,
        parameters
    );
    await plugin.exportImage!("source", "out", supplied, "real");
    expect(runtime.shared.exportImage).toHaveBeenLastCalledWith(
        "source",
        "out",
        parameters,
        "real",
        undefined
    );
    await plugin.crop!("source", "out", selection, supplied);
    expect(runtime.shared.crop).toHaveBeenLastCalledWith(
        "source",
        "out",
        selection,
        parameters
    );
    await plugin.readPixel!("source", 1, 2, supplied, "real", 4);
    expect(runtime.shared.readPixel).toHaveBeenLastCalledWith(
        "source",
        1,
        2,
        parameters,
        "real",
        4
    );
    await plugin.readSlice!("source", "horizontal", 2, supplied, "real");
    expect(runtime.shared.readSlice).toHaveBeenLastCalledWith(
        "source",
        "horizontal",
        2,
        parameters,
        "real"
    );
    await plugin.readRegion!("source", polygon, supplied, "real", 4);
    expect(runtime.shared.readRegion).toHaveBeenLastCalledWith(
        "source",
        polygon,
        parameters,
        "real",
        4
    );
});

test("generic metadata validation rejects ambiguous units and mismatched source grids", () => {
    for (const value of [null, [], undefined, "value"]) {
        expect(object(value)).toEqual({});
    }
    const record = { value: 2 };
    expect(object(record)).toBe(record);
    expect(number(-2, "Origin")).toBe(-2);
    expect(spacing(0.5)).toBe(0.5);
    for (const value of [NaN, Infinity, "2", null]) {
        expect(() => number(value, "Origin")).toThrow("finite number");
    }
    expect(() => spacing(0)).toThrow("positive");
    expect(() => spacing(-1)).toThrow("positive");
    const image = { name: "source", width: 3, height: 2 };
    dimensions(3, 2, image);
    expect(() => dimensions(3.1, 2, image)).toThrow("integer");
    expect(() => dimensions(3, 4, image)).toThrow("do not match");
});
