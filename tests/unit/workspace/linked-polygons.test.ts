import { test, expect, vi } from "vitest";
import { computed, ref, nextTick } from "vue";
import { useLinkedPolygons } from "../../../src/composables/useLinkedPolygons";
import { useNamedPolygons } from "../../../src/composables/useNamedPolygons";
import type { ImageWindow } from "../../../src/types/image-window";

const points = [
    { row: 0, column: 0 },
    { row: 0, column: 5 },
    { row: 10, column: 5 },
    { row: 10, column: 0 }
];

/**
 * Numerical preview fixtures with a second image twice as wide and tall.
 *
 * @returns Numerical preview fixtures with a second image twice as wide and
 * tall.
 */
function setup() {
    const windows = ref<ImageWindow[]>(
        [1, 2, 3].map(id => ({
            id,
            linked: id !== 3,
            image: {
                name: `${id}.test`,
                path: `${id}.test`,
                pluginId: "test",
                pluginName: "Test",
                width: id === 2 ? 20 : 10,
                height: id === 2 ? 40 : 20,
                previewDataUrl: "data:image/png;base64,AA=="
            },
            rect: { x: 0, y: 0, width: 520, height: 360 },
            minimized: false,
            maximized: false,
            z: id
        }))
    );
    const source = windows.value[0]!;
    const peer = windows.value[1]!;
    const refresh = vi.fn(async () => {});
    const clear = vi.fn(async (widget?: ImageWindow) => {
        if (widget) {
            delete widget.region;
            delete widget.activePolygonId;
        }
    });
    const named = useNamedPolygons(
        windows,
        computed(() => source),
        refresh,
        clear
    );
    return {
        windows,
        source,
        peer,
        refresh,
        clear,
        links: useLinkedPolygons(windows, named.record, refresh)
    };
}

test("linked polygon previews scale vertices and cursor without creating peer drafts", async () => {
    const { source, peer, links } = setup();
    source.polygonDrawing = true;
    links.preview(source, { points, cursor: { row: 6, column: 4 } });
    expect(links.previewFor(peer)?.points[2]).toEqual({ row: 20, column: 10 });
    expect(links.previewFor(peer)?.cursor).toEqual({ row: 12, column: 8 });
    expect(links.previewFor(source)).toBeUndefined();
    links.preview(peer, undefined);
    expect(links.previewFor(peer)).toBeDefined();
    await nextTick();
    source.polygonDrawing = false;
    await nextTick();
    expect(links.previewFor(peer)).toBeUndefined();
});

test("saved linked polygon copies share identity, select independently sampled grids, and rename/delete together", async () => {
    const { windows, source, peer, links, refresh, clear } = setup();
    links.commit(source, points);
    expect(source.polygons).toHaveLength(1);
    expect(peer.polygons?.[0]?.id).toBe(source.activePolygonId);
    expect(peer.region?.[2]).toEqual({ row: 20, column: 10 });
    expect(source.region).not.toBe(points);
    expect(peer.polygons?.[0]?.points).not.toBe(peer.region);
    expect(windows.value[2]!.polygons).toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(links.members(source)).toHaveLength(2);
    const id = source.activePolygonId!;
    links.rename(source, id, "Target");
    expect(peer.polygons?.[0]?.name).toBe("Target");
    peer.polygons!.push({ id: "other", name: "Clutter", points });
    expect(() => links.rename(source, id, "Clutter")).toThrow(/unique/);
    expect(source.polygons?.[0]?.name).toBe("Target");
    links.commit(source, source.polygons![0]!.points, source.polygons![0]);
    expect(source.polygons).toHaveLength(1);
    expect(peer.polygons).toHaveLength(2);
    await links.remove(source, id, clear);
    expect(source.polygons).toEqual([]);
    expect(peer.polygons?.map(polygon => polygon.name)).toEqual(["Clutter"]);
    expect(clear).toHaveBeenCalledTimes(2);
});

test("invalid or full peer libraries prevent partial linked polygon commits", () => {
    const { source, peer, links, refresh } = setup();
    expect(() => links.commit(source, points.slice(0, 2))).toThrow();
    expect(source.polygons).toBeUndefined();
    peer.polygons = Array.from({ length: 256 }, (_, id) => ({
        id: String(id),
        name: String(id),
        points
    }));
    expect(() => links.commit(source, points)).toThrow(/256/);
    expect(source.polygons).toBeUndefined();
    expect(refresh).not.toHaveBeenCalled();
});

test("polygon mode toggles the whole linked analysis group and leaves unlinked windows alone", () => {
    const { windows, source, peer, links } = setup();
    source.cropping = true;
    peer.cropping = true;
    links.setMode(source, true);
    expect(source.polygonDrawing).toBe(true);
    expect(peer.polygonDrawing).toBe(true);
    expect(source.cropping).toBe(false);
    expect(peer.cropping).toBe(false);
    expect(windows.value[2]!.polygonDrawing).toBeUndefined();
    links.setMode(peer, false);
    expect(source.polygonDrawing).toBe(false);
    expect(peer.polygonDrawing).toBe(false);
});
