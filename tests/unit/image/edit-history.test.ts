// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { ref } from "vue";
import { useImageEditHistory } from "../../../src/composables/useImageEditHistory";
import type { ImageAPI, ImageInfo } from "../../../src/types/image";
import type { ImageWindow } from "../../../src/types/image-window";
import { EditHistory, undoShortcut } from "../../../src/utils/edit-history";

afterEach(() => {
    delete window.images;
    document.body.innerHTML = "";
});

test("history snapshots are immutable, bounded, deduplicate no-ops and branch after undo", () => {
    const initial = { points: [0] };
    const history = new EditHistory(initial, 2);
    initial.points.push(99);
    expect(history.commit({ points: [0] })).toBe(false);
    history.commit({ points: [1] });
    history.commit({ points: [2] });
    history.commit({ points: [3] });
    const peek = history.peek("undo")!;
    peek.points.push(99);
    expect(history.move("undo")).toEqual({ points: [2] });
    expect(history.move("undo")).toEqual({ points: [1] });
    expect(history.move("undo")).toBeUndefined();
    expect(history.canRedo).toBe(true);
    expect(history.commit({ points: [1] })).toBe(false);
    expect(history.canRedo).toBe(true);
    history.commit({ points: [4] });
    expect(history.canRedo).toBe(false);
    expect(history.move("undo")).toEqual({ points: [1] });
    expect(history.move("redo")).toEqual({ points: [4] });
});

test("shortcuts support both platforms and preserve native text editing", () => {
    expect(
        undoShortcut(new KeyboardEvent("keydown", { key: "z", metaKey: true }))
    ).toBe("undo");
    expect(
        undoShortcut(
            new KeyboardEvent("keydown", {
                key: "Z",
                ctrlKey: true,
                shiftKey: true
            })
        )
    ).toBe("redo");
    expect(
        undoShortcut(new KeyboardEvent("keydown", { key: "y", ctrlKey: true }))
    ).toBe("redo");
    expect(
        undoShortcut(
            new KeyboardEvent("keydown", {
                key: "z",
                ctrlKey: true,
                altKey: true
            })
        )
    ).toBeUndefined();
    expect(
        undoShortcut(new KeyboardEvent("keydown", { key: "z" }))
    ).toBeUndefined();
    const input = document.createElement("input");
    let result: ReturnType<typeof undoShortcut>;
    input.addEventListener("keydown", event => {
        result = undoShortcut(event);
    });
    input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true })
    );
    expect(result).toBeUndefined();
});

/**
 * Create minimal live windows so history exercises real reactive widget
 * identity.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @returns Minimal live windows so history exercises real reactive widget
 * identity.
 */
function widget(id: number): ImageWindow {
    return {
        id,
        image: {
            name: "source.png",
            path: `/source-${id}.png`,
            pluginId: "nova.raster",
            pluginName: "Raster"
        },
        rect: { x: 0, y: 0, width: 300, height: 200 },
        minimized: false,
        maximized: false,
        z: id
    };
}

test("applied undo is per window and failed file reloads do not consume history", async () => {
    const windows = ref([widget(1), widget(2)]);
    const first = windows.value[0]!,
        second = windows.value[1]!;
    const restore = vi.fn(
        (target: ImageWindow, image: ImageInfo, name: string) => {
            target.image = { ...image, name };
        }
    );
    const history = useImageEditHistory(windows, restore);
    const next = { ...first.image, path: "/edited.png" };
    history.record(first, next, first.image.name);
    first.image = next;
    const open = vi
        .fn()
        .mockRejectedValueOnce(new Error("Missing working file"));
    window.images = { open } as unknown as ImageAPI;
    await history.move(first, "undo");
    expect(first.image.path).toBe("/edited.png");
    expect(history.state(first)).toEqual({ canUndo: true, canRedo: false });
    expect(history.state(second)).toEqual({ canUndo: false, canRedo: false });
    open.mockResolvedValueOnce({ ...next, path: "/source-1.png" });
    await history.move(first, "undo");
    expect(first.image.path).toBe("/source-1.png");
    expect(history.state(first)).toEqual({ canUndo: false, canRedo: true });
    open.mockResolvedValueOnce(next);
    await history.move(first, "redo");
    expect(first.image.path).toBe("/edited.png");
    expect(first.loading).toBe(false);
    history.clear();
    expect(history.state(first)).toEqual({ canUndo: false, canRedo: false });
});

test("missing restore results and closed windows leave undo history unconsumed", async () => {
    const windows = ref([widget(1)]);
    const first = windows.value[0]!;
    const restore = vi.fn();
    const history = useImageEditHistory(windows, restore);
    history.record(
        first,
        { ...first.image, path: "/edited.png" },
        first.image.name
    );
    const open = vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce("Read failed");
    window.images = { open } as unknown as ImageAPI;
    await history.move(first, "undo");
    expect(first.error).toBe("Unable to restore the image edit.");
    await history.move(first, "undo");
    expect(first.error).toBe("Read failed");
    let finish!: (image: ImageInfo) => void;
    open.mockImplementationOnce(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const pending = history.move(first, "undo");
    windows.value = [];
    finish({ ...first.image });
    await pending;
    expect(restore).not.toHaveBeenCalled();
    expect(history.state(first).canUndo).toBe(true);
});
