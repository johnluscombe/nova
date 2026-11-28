import { test, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
    fitWindowState,
    loadWindowState,
    saveWindowState
} from "../../../src-electron/window-state";

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const state = { x: 100, y: 80, width: 1000, height: 600, maximized: true };

test("window preferences round-trip and invalid files fall back safely", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-window-state-"));
    const file = path.join(directory, "window-state.json");

    try {
        expect(await loadWindowState(file, [primary])).toBeUndefined();
        saveWindowState(file, state);
        expect(await loadWindowState(file, [primary])).toEqual(state);
        saveWindowState(file, { ...state, maximized: false });
        expect((await loadWindowState(file, [primary]))?.maximized).toBe(false);
        await writeFile(file, "not json");
        expect(await loadWindowState(file, [primary])).toBeUndefined();
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("restores bounds on a secondary monitor with negative coordinates", () => {
    const secondary = { x: -1600, y: 0, width: 1600, height: 900 };
    const saved = { ...state, x: -1500 };

    expect(fitWindowState(saved, [primary, secondary])).toEqual(saved);
});

test("recenters a disconnected monitor's window and clamps oversize bounds", () => {
    expect(fitWindowState({ ...state, x: 4000 }, [primary])).toEqual({
        ...state,
        x: 460,
        y: 220
    });
    expect(
        fitWindowState(
            { ...state, x: 1800, y: 1000, width: 3000, height: 2000 },
            [primary]
        )
    ).toEqual({
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
        maximized: true
    });
    expect(
        fitWindowState({ ...state, width: 10, height: 10 }, [primary])
    ).toEqual({
        ...state,
        width: 640,
        height: 420
    });
});

test("rejects malformed native window preferences", () => {
    for (const invalid of [
        null,
        {},
        { ...state, x: NaN },
        { ...state, width: -1 },
        { ...state, maximized: "yes" }
    ]) {
        expect(fitWindowState(invalid, [primary])).toBeUndefined();
    }
    expect(fitWindowState(state, [])).toBeUndefined();
});

test("an unwritable window-state destination does not prevent application shutdown", async () => {
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-state-write-error-")
    );
    const blocked = path.join(directory, "not-a-directory");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
        await writeFile(blocked, "existing file");
        expect(() =>
            saveWindowState(path.join(blocked, "window-state.json"), state)
        ).not.toThrow();
        expect(warning).toHaveBeenCalledOnce();
    } finally {
        warning.mockRestore();
        await rm(directory, { recursive: true, force: true });
    }
});
