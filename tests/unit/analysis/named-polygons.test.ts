import { test, expect, vi } from "vitest";
import { computed, ref } from "vue";
import { useNamedPolygons } from "../../../src/composables/useNamedPolygons";
import { MAX_NAMED_POLYGONS } from "../../../src/constants/polygons";
import type { ImageWindow } from "../../../src/types/image-window";
import { validateNamedPolygons } from "../../../src/types/region";
import { validateWorkspace } from "../../../src/types/workspace";

const points = [
    { row: 0, column: 0 },
    { row: 0, column: 4 },
    { row: 4, column: 4 },
    { row: 4, column: 0 }
];

/**
 * Supply real reactive window state while isolating asynchronous source
 * statistics.
 *
 * @returns Supply real reactive window state while isolating asynchronous
 * source statistics.
 */
function fixture() {
    const windows = ref<ImageWindow[]>([
        {
            id: 1,
            image: {
                name: "radar.test",
                path: "/radar.test",
                pluginId: "test",
                pluginName: "Test image",
                width: 8,
                height: 8
            },
            rect: { x: 0, y: 0, width: 520, height: 360 },
            z: 1,
            minimized: false,
            maximized: false
        }
    ]);
    const widget = windows.value[0]!;
    const refresh = vi.fn(async () => {});
    const clear = vi.fn(async (target?: ImageWindow) => {
        if (target) {
            delete target.region;
            delete target.activePolygonId;
        }
    });
    const library = useNamedPolygons(
        windows,
        computed(() => windows.value[0]),
        refresh,
        clear
    );
    return { widget, library, refresh, clear };
}

test("named regions retain independent vertices, unique names, selection and deletion", async () => {
    const { widget, library, refresh, clear } = fixture();
    library.record(widget, points);
    library.record(widget, points);
    const [first, second] = widget.polygons!;
    expect(first!.points).toEqual(points);
    expect(first!.points[0]).not.toBe(points[0]);
    expect(second!.name).toBe("Polygon 2");
    library.open();
    library.rename(first!.id, " Target ");
    library.rename(second!.id, "target");
    expect(library.error.value).toContain("unique");
    expect(second!.name).toBe("Polygon 2");
    library.select(first!.id);
    expect(widget.activePolygonId).toBe(first!.id);
    expect(widget.region).toEqual(points);
    expect(widget.region).not.toBe(first!.points);
    expect(widget.statisticsOpen).toBe(true);
    expect(refresh).toHaveBeenCalledWith(widget);
    await library.remove(second!.id);
    expect(clear).not.toHaveBeenCalled();
    await library.remove(first!.id);
    expect(clear).toHaveBeenCalledWith(widget);
    expect(widget.polygons).toEqual([]);
});

test("workspace libraries validate names, IDs, geometry and active references", () => {
    const { widget, library } = fixture();
    library.record(widget, points);
    library.open();
    library.select(widget.polygons![0]!.id);
    const saved = {
        id: widget.id,
        path: widget.image.path,
        pluginId: widget.image.pluginId,
        rect: widget.rect,
        z: widget.z,
        minimized: false,
        maximized: false,
        polygons: widget.polygons,
        activePolygonId: widget.activePolygonId,
        region: widget.region
    };
    expect(validateWorkspace(JSON.parse(JSON.stringify([saved])))).toEqual([
        saved
    ]);
    expect(() =>
        validateWorkspace([{ ...saved, activePolygonId: "missing" }])
    ).toThrow(/active named polygon/);
    const polygon = widget.polygons![0]!;
    for (const invalid of [
        null,
        [polygon, polygon],
        [{ ...polygon, name: " " }],
        [{ ...polygon, name: "x".repeat(81) }],
        [{ ...polygon, points: points.slice(0, 2) }]
    ]) {
        expect(() => validateNamedPolygons(invalid)).toThrow();
    }
    expect(validateNamedPolygons([polygon])[0]!.points).not.toBe(
        polygon.points
    );
    widget.image.width = 2;
    library.select(polygon.id);
    expect(library.error.value).toContain("inside the image");
});

test("region libraries preserve shared identities and avoid default-name collisions", () => {
    const { widget, library } = fixture();
    library.record(widget, points, { id: "shared", name: "Polygon 2" });
    library.record(widget, points);
    expect(widget.polygons!.map(polygon => polygon.name)).toEqual([
        "Polygon 2",
        "Polygon 3"
    ]);
    const changed = points.map(point => ({
        row: point.row + 1,
        column: point.column
    }));
    library.record(widget, changed, {
        id: "shared",
        name: "Unused replacement"
    });
    expect(widget.polygons).toHaveLength(2);
    expect(widget.polygons![0]).toMatchObject({
        id: "shared",
        name: "Polygon 2",
        points: changed
    });
    library.record(widget, points, { id: "another", name: "POLYGON 2" });
    expect(widget.polygons![2]!.name).toBe("Polygon 4");
});

test("region manager captures existing drafts and handles a full or dismissed library", async () => {
    const { widget, library, refresh } = fixture();
    widget.region = points;
    library.open();
    expect(widget.polygons).toHaveLength(1);
    library.select("missing");
    library.rename("missing", "Ignored");
    expect(refresh).not.toHaveBeenCalled();
    delete widget.activePolygonId;
    widget.polygons = Array.from(
        { length: MAX_NAMED_POLYGONS },
        (_, index) => ({
            id: String(index),
            name: `Saved ${index}`,
            points
        })
    );
    library.open();
    expect(library.error.value).toContain("Delete one");
    library.close();
    library.select("0");
    library.rename("0", "Ignored");
    await library.remove("0");
    expect(library.manager.value).toBeUndefined();
    expect(widget.polygons).toHaveLength(MAX_NAMED_POLYGONS);
});
