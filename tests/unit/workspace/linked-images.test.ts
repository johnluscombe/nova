import { test, expect } from "vitest";
import { ref } from "vue";
import { useLinkedImages } from "../../../src/composables/useLinkedImages";
import { isImageLinkView } from "../../../src/types/image-link";
import type { ImageWindow } from "../../../src/types/image-window";

/**
 * Small source windows exercise group behavior independently of renderer
 * geometry.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @returns Small source windows exercise group behavior independently of
 * renderer geometry.
 */
function window(id: number): ImageWindow {
    return {
        id,
        image: {
            name: `${id}`,
            path: `${id}`,
            pluginId: "test",
            pluginName: "Test"
        },
        rect: { x: 0, y: 0, width: 200, height: 200 },
        z: id,
        minimized: false,
        maximized: false
    };
}

test("only selected windows share navigation; leaving retains an independent view", () => {
    const a = window(1),
        b = window(2),
        c = window(3);
    const windows = ref([a, b, c]);
    const links = useLinkedImages(windows);
    const [first, second, third] = windows.value as [
        ImageWindow,
        ImageWindow,
        ImageWindow
    ];
    links.toggleLink(first);
    links.updateView(first, { x: 0.3, y: 0.4, zoom: 2 });
    links.toggleLink(second);
    expect(second.navigation).toEqual(first.navigation);
    expect(second.navigation).not.toBe(first.navigation);
    links.updateView(second, { x: 0.6, y: 0.7, zoom: 4 });
    expect(first.navigation).toEqual(second.navigation);
    expect(third.navigation).toBeUndefined();
    links.toggleLink(second);
    links.updateView(first, { x: 0.5, y: 0.5, zoom: 1 });
    expect(second.navigation?.zoom).toBe(4);
    links.updateView(second, { x: 0.2, y: 0.3, zoom: 2 });
    expect(first.navigation?.zoom).toBe(1);
    windows.value.splice(0, 1);
    links.updateView(second, { x: 0.4, y: 0.5, zoom: 3 });
    expect(second.navigation?.zoom).toBe(3);
});

test("cursor leave is source-aware and membership changes clear its transient crosshair", () => {
    const windows = ref([window(1), window(2)]);
    const links = useLinkedImages(windows);
    const [a, b] = windows.value as [ImageWindow, ImageWindow];
    links.toggleLink(a);
    links.toggleLink(b);
    links.updateCursor(a, { x: 0.2, y: 0.8 });
    links.updateCursor(b, { x: 0.4, y: 0.6 });
    links.updateCursor(a, undefined);
    expect(links.linkedCursor.value?.sourceId).toBe(b.id);
    links.toggleLink(b);
    expect(links.linkedCursor.value).toBeUndefined();
});

test("workspace views reject malformed coordinates and unbounded zoom", () => {
    expect(isImageLinkView({ x: 0.5, y: 0.5, zoom: 2 })).toBe(true);
    for (const value of [
        null,
        {},
        { x: NaN, y: 0.5, zoom: 2 },
        { x: 2, y: 0.5, zoom: 2 },
        { x: 0.5, y: 0.5, zoom: 33 }
    ]) {
        expect(isImageLinkView(value)).toBe(false);
    }
});
