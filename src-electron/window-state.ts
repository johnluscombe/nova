import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Rectangle } from "electron";

/** Persisted normal window bounds in DIP coordinates and maximization state. */
export interface SavedWindowState extends Rectangle {
    maximized: boolean;
}

/**
 * Fit saved normal bounds to a connected display using Electron's DIP
 * coordinates.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @param workAreas - Connected display work areas in device-independent
 * pixels.
 * @returns Saved bounds fitted to a connected display, or undefined if
 * invalid.
 */
export function fitWindowState(
    value: unknown,
    workAreas: Rectangle[]
): SavedWindowState | undefined {
    const state = value as SavedWindowState | null;

    if (
        !state ||
        ![state.x, state.y, state.width, state.height].every(
            Number.isSafeInteger
        ) ||
        state.width <= 0 ||
        state.height <= 0 ||
        typeof state.maximized !== "boolean" ||
        !workAreas.length
    ) {
        return undefined;
    }

    const overlap = (area: Rectangle) =>
        Math.max(
            0,
            Math.min(state.x + state.width, area.x + area.width) -
                Math.max(state.x, area.x)
        ) *
        Math.max(
            0,
            Math.min(state.y + state.height, area.y + area.height) -
                Math.max(state.y, area.y)
        );

    const display = workAreas.reduce((best, area) =>
        overlap(area) > overlap(best) ? area : best
    );
    const width = Math.min(display.width, Math.max(640, state.width));
    const height = Math.min(display.height, Math.max(420, state.height));
    const visible = overlap(display) > 0;

    return {
        width,
        height,
        x: visible
            ? Math.max(
                  display.x,
                  Math.min(state.x, display.x + display.width - width)
              )
            : display.x + Math.round((display.width - width) / 2),
        y: visible
            ? Math.max(
                  display.y,
                  Math.min(state.y, display.y + display.height - height)
              )
            : display.y + Math.round((display.height - height) / 2),
        maximized: state.maximized
    };
}

/**
 * Ignore missing or invalid preferences rather than preventing application
 * startup.
 *
 * @param file - Local file or path used by this operation.
 * @param workAreas - Connected display work areas in device-independent
 * pixels.
 * @returns Validated saved bounds, or undefined when unavailable.
 */
export async function loadWindowState(file: string, workAreas: Rectangle[]) {
    try {
        return fitWindowState(
            JSON.parse(await readFile(file, "utf8")),
            workAreas
        );
    } catch {
        return undefined;
    }
}

/**
 * Finish the small atomic write before Electron destroys the closing window.
 *
 * @param file - Local file or path used by this operation.
 * @param state - Current or persisted state being validated or applied.
 */
export function saveWindowState(file: string, state: SavedWindowState): void {
    try {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, JSON.stringify(state), "utf8");
        renameSync(`${file}.tmp`, file);
    } catch (error) {
        console.warn("Unable to save Nova window state:", error);
    }
}
