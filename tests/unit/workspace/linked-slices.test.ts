import { test, expect } from "vitest";
import { nextTick, ref } from "vue";
import { useLinkedImages } from "../../../src/composables/useLinkedImages";
import type { ImageWindow } from "../../../src/types/image-window";
import {
    combineSlices,
    relativeSlice,
    sliceFraction
} from "../../../src/utils/linked-slices";

/**
 * Different source dimensions exercise normalized selector positions.
 *
 * @param id - Stable identifier of the target window, item, or request.
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @returns Different source dimensions exercise normalized selector positions.
 */
function image(id: number, width: number, height: number): ImageWindow {
    return {
        id,
        linked: true,
        image: {
            name: `${id}.test`,
            path: `${id}.test`,
            pluginId: "test",
            pluginName: "Test",
            width,
            height,
            previewDataUrl: "data:image/png;base64,AA=="
        },
        rect: { x: 0, y: 0, width: 520, height: 360 },
        z: id,
        minimized: false,
        maximized: false
    };
}

test("linked slice previews map pixel centers and ignore stale blur events", async () => {
    const windows = ref([image(1, 40, 20), image(2, 80, 40)]);
    const [a, b] = windows.value as [ImageWindow, ImageWindow];
    const links = useLinkedImages(windows);
    links.updateSlice(a, { orientation: "horizontal", index: 5 });
    expect(links.linkedSlice.value?.fraction).toBe(5.5 / 20);
    expect(
        relativeSlice(b.image, "horizontal", links.linkedSlice.value!.fraction)
            .index
    ).toBe(11);
    links.updateSlice(b, { orientation: "vertical", index: 79 });
    links.updateSlice(a, undefined);
    expect(links.linkedSlice.value?.sourceId).toBe(b.id);
    expect(relativeSlice(a.image, "vertical", 1).index).toBe(39);
    expect(sliceFraction(a.image, { orientation: "vertical", index: 0 })).toBe(
        0.5 / 40
    );
    links.toggleLink(b);
    expect(links.linkedSlice.value).toBeUndefined();
    links.updateSlice(a, { orientation: "horizontal", index: 3 });
    await nextTick();
    windows.value = [b];
    await nextTick();
    expect(links.linkedSlice.value).toBeUndefined();
});

test("combined slices retain matching axes and label incompatible positions and values", () => {
    const data = {
        points: [
            { position: -5, value: 2 },
            { position: 5, value: null }
        ],
        positionLabel: "Cross-range (m)",
        valueLabel: "Amplitude"
    };
    const combined = combineSlices([
        { name: "a", data },
        { name: "b", data: { ...data, points: [{ position: 0, value: 8 }] } }
    ]);
    expect(combined.positionLabel).toBe("Cross-range (m)");
    expect(combined.series?.[0]?.data.points).toEqual(data.points);
    const mixed = combineSlices([
        { name: "a", data },
        {
            name: "b",
            data: {
                points: [
                    { position: 10, value: 4 },
                    { position: 0, value: 7 }
                ],
                positionLabel: "Row (pixel)",
                valueLabel: "Power"
            }
        }
    ]);
    expect(mixed.positionLabel).toBe("Relative position (%)");
    expect(mixed.valueLabel).toBe("Value (see legend)");
    expect(
        mixed.series?.map(item => item.data.points.map(point => point.position))
    ).toEqual([
        [0, 100],
        [0, 100]
    ]);
    expect(mixed.comparisonNote).toContain(
        "different value quantities or units"
    );
    expect(data.points[0]!.position).toBe(-5);
});

test("linked pixel inspection is source-aware and clears when its owner disables inspection", async () => {
    const windows = ref([image(1, 40, 20), image(2, 80, 40)]);
    const [a, b] = windows.value as [ImageWindow, ImageWindow];
    a.pixelValuesEnabled = true;
    b.pixelValuesEnabled = true;
    const links = useLinkedImages(windows);
    links.updatePixel(a, { x: 10.5 / 40, y: 5.5 / 20 });
    expect(links.linkedPixel.value?.sourceId).toBe(a.id);
    links.updatePixel(b, { x: 0.6, y: 0.4 });
    links.updatePixel(a, undefined);
    expect(links.linkedPixel.value?.sourceId).toBe(b.id);
    await nextTick();
    b.pixelValuesEnabled = false;
    await nextTick();
    expect(links.linkedPixel.value).toBeUndefined();
    links.updatePixel(b, { x: 0.2, y: 0.3 });
    expect(links.linkedPixel.value).toBeUndefined();
    a.image.path = "ordinary.png";
    links.updatePixel(a, { x: 0.2, y: 0.3 });
    expect(links.linkedPixel.value).toBeUndefined();
});
