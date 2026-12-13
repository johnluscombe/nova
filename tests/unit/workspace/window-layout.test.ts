import { test, expect } from "vitest";
import { ref, computed, reactive } from "vue";
import { useWindowLayout } from "../../../src/composables/useWindowLayout";
import type { ImageWindow } from "../../../src/types/image-window";
import {
    halfRegion,
    isWindowRegion,
    regionRect,
    tileRegions,
    windowSnapTarget
} from "../../../src/utils/window-geometry";

/**
 * Build a workspace with a linked pair and a newer independent window.
 *
 * @returns A workspace with a linked pair and a newer independent window.
 */
function workspace() {
    const windows = ref(
        [1, 2, 3].map(
            id =>
                ({
                    id,
                    image: {
                        name: `${id}.png`,
                        path: `/${id}.png`,
                        pluginId: "test",
                        pluginName: "Test"
                    },
                    rect: { x: id * 20, y: id * 20, width: 400, height: 300 },
                    minimized: false,
                    maximized: false,
                    z: id,
                    linked: id !== 3,
                    navigation: { x: 0.5, y: 0.5, zoom: 2 }
                }) as ImageWindow
        )
    );
    const activeId = ref(1);
    const active = computed(() =>
        windows.value.find(
            widget => widget.id === activeId.value && !widget.minimized
        )
    );
    const bounds = reactive({ width: 1000, height: 600 });
    let z = 3;
    const layout = useWindowLayout(windows, active, bounds, widget => {
        activeId.value = widget.id;
        widget.z = ++z;
    });
    return { windows, active, bounds, layout };
}

test("side-by-side prefers a linked partner and restores the preceding geometry", () => {
    const { windows, active, layout } = workspace();
    const original = windows.value.map(widget => ({ ...widget.rect }));
    layout.arrange("pair");
    expect(windows.value[0]!.rect).toEqual({
        x: 0,
        y: 0,
        width: 500,
        height: 600
    });
    expect(windows.value[1]!.rect).toEqual({
        x: 500,
        y: 0,
        width: 500,
        height: 600
    });
    expect(windows.value[2]!.rect).toEqual(original[2]);
    expect(active.value?.id).toBe(1);
    expect(windows.value[0]!.navigation?.zoom).toBe(2);
    layout.arrange("restore-layout");
    expect(windows.value.map(widget => widget.rect)).toEqual(original);
    expect(windows.value.every(widget => !widget.placement)).toBe(true);
});

test("switching snap sides retains the free rectangle and half regions resize exactly", () => {
    const { active, bounds, layout } = workspace();
    const original = { ...active.value!.rect };
    layout.arrange("left");
    layout.arrange("right");
    expect(active.value?.restoreRect).toEqual(original);
    expect(
        regionRect(active.value!.placement!, { width: 1200, height: 800 })
    ).toEqual({ x: 600, y: 0, width: 600, height: 800 });
    bounds.width = 300;
    expect(regionRect(halfRegion("right"), bounds)).toEqual({
        x: 150,
        y: 0,
        width: 150,
        height: 600
    });
    bounds.width = 1000;
    layout.arrange("restore-window");
    expect(active.value?.rect).toEqual(original);
    expect(active.value?.placement).toBeUndefined();
});

test("tiling has no overlapping cells even when space is smaller than normal window minimums", () => {
    for (const count of [1, 2, 3, 4, 10, 30]) {
        const regions = tileRegions(count, { width: 300, height: 200 });
        expect(regions).toHaveLength(count);
        expect(regions.every(isWindowRegion)).toBe(true);
        expect(
            regions.reduce(
                (sum, region) => sum + region.width * region.height,
                0
            )
        ).toBeCloseTo(1);
        for (let i = 0; i < count; i++) {
            for (let j = i + 1; j < count; j++) {
                const a = regions[i]!,
                    b = regions[j]!;
                const overlap =
                    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
                const vertical =
                    Math.min(a.y + a.height, b.y + b.height) -
                    Math.max(a.y, b.y);
                expect(overlap > 1e-8 && vertical > 1e-8).toBe(false);
            }
        }
    }
    expect(isWindowRegion({ x: 0.8, y: 0, width: 0.5, height: 1 })).toBe(false);
    expect(isWindowRegion({ x: NaN, y: 0, width: 0.5, height: 1 })).toBe(false);
});

test("minimize/restore all and cascade preserve every window and layout history clears with the workspace", () => {
    const { windows, layout } = workspace();
    layout.arrange("minimize-all");
    expect(layout.state.value.hasActive).toBe(false);
    expect(layout.state.value.hasMinimized).toBe(true);
    layout.arrange("restore-all");
    expect(windows.value.every(widget => !widget.minimized)).toBe(true);
    layout.arrange("tile");
    expect(windows.value.every(widget => !!widget.placement)).toBe(true);
    layout.arrange("cascade");
    expect(
        windows.value.every(widget => !widget.placement && !widget.maximized)
    ).toBe(true);
    expect(
        new Set(windows.value.map(widget => widget.rect.x)).size
    ).toBeGreaterThan(1);
    layout.clear();
    expect(layout.state.value.canRestoreLayout).toBe(false);
});

test("snapping requires exact window-edge contact without entry or release margins", () => {
    const bounds = { width: 1000, height: 600 };
    const rect = { x: 200, y: 150, width: 400, height: 250 };
    expect(windowSnapTarget({ ...rect, x: 0 }, bounds, { x: -200, y: 0 })).toBe(
        "left"
    );
    expect(
        windowSnapTarget({ ...rect, x: 600 }, bounds, { x: 400, y: 0 })
    ).toBe("right");
    expect(windowSnapTarget({ ...rect, y: 0 }, bounds, { x: 0, y: -150 })).toBe(
        "maximize"
    );
    expect(
        windowSnapTarget({ ...rect, x: -100 }, bounds, { x: -300, y: 0 })
    ).toBe("left");
    expect(
        windowSnapTarget({ ...rect, x: 1 }, bounds, { x: -199, y: 0 })
    ).toBeUndefined();
    expect(
        windowSnapTarget({ ...rect, x: 599 }, bounds, { x: 399, y: 0 })
    ).toBeUndefined();
    expect(
        windowSnapTarget({ ...rect, y: 1 }, bounds, { x: 0, y: -149 })
    ).toBeUndefined();
    expect(
        windowSnapTarget({ ...rect, x: 0 }, bounds, { x: -5, y: 0 })
    ).toBeUndefined();
    expect(
        windowSnapTarget({ ...rect, x: NaN }, bounds, { x: -200, y: 0 })
    ).toBeUndefined();
});

test("maximizing from a snap preserves free geometry for Restore Window", () => {
    const { active, layout } = workspace();
    const free = { ...active.value!.rect };
    layout.arrange("left");
    layout.arrange("maximize");
    expect(active.value?.maximized).toBe(true);
    layout.arrange("restore-window");
    expect(active.value?.maximized).toBe(false);
    expect(active.value?.rect).toEqual(free);
});

test("layout commands safely ignore missing windows, empty history and zero bounds", () => {
    const { windows, active, bounds, layout } = workspace();
    const original = windows.value.map(widget => ({ ...widget.rect }));
    layout.arrange("restore-layout");
    layout.arrange("restore-window");
    bounds.width = 0;
    layout.snap(active.value!, "left");
    layout.arrange("tile");
    expect(windows.value.map(widget => widget.rect)).toEqual(original);
    bounds.width = 1000;
    windows.value.splice(1);
    layout.arrange("pair");
    expect(windows.value[0]!.rect).toEqual(original[0]);
    windows.value = [];
    layout.arrange("cascade");
    expect(layout.state.value.hasActive).toBe(false);
});

test("restoring a layout tolerates closed windows and retains snapped restore geometry", () => {
    const { windows, active, layout } = workspace();
    const free = { ...active.value!.rect };
    layout.arrange("left");
    layout.arrange("tile");
    windows.value.splice(2, 1);
    layout.arrange("restore-layout");
    expect(active.value!.placement).toEqual(halfRegion("left"));
    expect(active.value!.restoreRect).toEqual(free);
    layout.arrange("restore-window");
    expect(active.value!.rect).toEqual(free);
});
