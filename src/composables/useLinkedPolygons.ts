import { ref, watch, type Ref } from "vue";
import type { PolygonPoint } from "@nova/plugin-sdk";
import { MAX_NAMED_POLYGONS } from "../constants/polygons";
import type { ImageWindow } from "@/types/image-window";
import {
    validatePolygon,
    type NamedPolygon,
    type PolygonDraft
} from "@/types/region";
import { supportsLinkedSlice } from "@/utils/linked-slices";

/**
 * Coordinate linked draft overlays and persistent region selections in
 * relative source-grid coordinates.
 *
 * @param windows - Reactive image windows owned by the current workspace.
 * @param record - Callback recording a completed edit or polygon.
 * @param refresh - Callback refreshing the selected image or derived analysis.
 * @returns Reactive state and actions for linked polygons.
 */
export function useLinkedPolygons(
    windows: Ref<ImageWindow[]>,
    record: (
        widget: ImageWindow,
        points: PolygonPoint[],
        identity?: { id: string; name: string }
    ) => void,
    refresh: (widget: ImageWindow) => Promise<void>
) {
    const draft = ref<{ sourceId: number; value: PolygonDraft }>();

    /**
     * Enable or disable drawing across the current linked scientific-image
     * group.
     *
     * @param source - Original source product, image, or dataset.
     * @param enabled - Whether the requested feature should be enabled.
     */
    function setMode(source: ImageWindow, enabled: boolean) {
        draft.value = undefined;
        for (const widget of windows.value) {
            if (
                widget === source ||
                (source.linked && widget.linked && supportsLinkedSlice(widget))
            ) {
                widget.polygonDrawing = enabled;
                if (enabled) {
                    widget.cropping = false;
                }
            }
        }
    }

    /**
     * Match image edges, allowing exact outer boundaries and fractional source
     * coordinates.
     *
     * @param points - Ordered points in the operation’s source coordinate
     * system.
     * @param source - Original source product, image, or dataset.
     * @param target - Destination or receiving object for the requested
     * operation.
     * @returns Match image edges, allowing exact outer boundaries and
     * fractional source coordinates.
     */
    function map(
        points: PolygonPoint[],
        source: ImageWindow,
        target: ImageWindow
    ) {
        return points.map(point => ({
            row: (point.row / source.image.height!) * target.image.height!,
            column: (point.column / source.image.width!) * target.image.width!
        }));
    }

    /**
     * Ignore stale cancellations from peers while another image owns the
     * drawing.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param value - Untrusted or current value to validate or transform.
     */
    function preview(widget: ImageWindow, value: PolygonDraft | undefined) {
        if (value && widget.linked && supportsLinkedSlice(widget)) {
            draft.value = { sourceId: widget.id, value };
        } else if (draft.value?.sourceId === widget.id) {
            draft.value = undefined;
        }
    }

    /**
     * Project the source's live vertices onto another linked image without
     * creating a second drawing session.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @returns Project the source's live vertices onto another linked image
     * without creating a second drawing session.
     */
    function previewFor(widget: ImageWindow): PolygonDraft | undefined {
        const source = windows.value.find(
            item => item.id === draft.value?.sourceId
        );
        if (
            !source ||
            source === widget ||
            !source.linked ||
            !widget.linked ||
            !supportsLinkedSlice(widget) ||
            !draft.value
        ) {
            return;
        }
        const value = draft.value.value;

        return {
            points: map(value.points, source, widget),
            cursor: value.cursor
                ? map([value.cursor], source, widget)[0]
                : undefined
        };
    }

    /**
     * Prevalidate every copy before changing any image's saved library or
     * statistics selection.
     *
     * @param source - Original source product, image, or dataset.
     * @param points - Ordered points in the operation’s source coordinate
     * system.
     * @param saved - Persisted state to restore after validation.
     */
    function commit(
        source: ImageWindow,
        points: PolygonPoint[],
        saved?: NamedPolygon
    ) {
        const targets = [
            source,
            ...windows.value.filter(
                widget =>
                    widget !== source &&
                    source.linked &&
                    widget.linked &&
                    supportsLinkedSlice(widget)
            )
        ];
        const id = saved?.id ?? crypto.randomUUID();
        const copies = targets.map(widget => {
            let mapped;

            if (widget === source) {
                mapped = points.map(point => ({ ...point }));
            } else {
                mapped = map(points, source, widget);
            }
            const polygon = validatePolygon(
                mapped,
                widget.image.width!,
                widget.image.height!
            );
            if (
                !widget.polygons?.some(item => item.id === id) &&
                (widget.polygons?.length ?? 0) >= MAX_NAMED_POLYGONS
            ) {
                throw new Error(
                    `${widget.image.name} has ${MAX_NAMED_POLYGONS} saved polygons. Delete one before drawing another.`
                );
            }
            return { widget, points: polygon };
        });
        let index =
            Math.max(
                0,
                ...targets.map(widget => widget.polygons?.length ?? 0)
            ) + 1;
        while (
            targets.some(widget =>
                widget.polygons?.some(
                    item => item.name.toLowerCase() === `polygon ${index}`
                )
            )
        ) {
            index++;
        }
        const name = saved?.name ?? `Polygon ${index}`;
        for (const item of copies) {
            record(item.widget, item.points, { id, name });
            item.widget.region = item.points;
            item.widget.polygonDrawing = false;
            item.widget.cropping = false;
            item.widget.statisticsOpen = true;
            void refresh(item.widget);
        }
        preview(source, undefined);
    }

    /**
     * Return only linked windows displaying the same saved region identity.
     *
     * @param source - Original source product, image, or dataset.
     * @returns Only linked windows displaying the same saved region identity.
     */
    function members(source: ImageWindow) {
        if (source.linked && source.region && source.activePolygonId) {
            return windows.value.filter(
                widget =>
                    widget.linked &&
                    widget.region &&
                    widget.activePolygonId === source.activePolygonId &&
                    supportsLinkedSlice(widget)
            );
        }
        return [];
    }

    /**
     * Locate copies of one saved region within the current link group.
     *
     * @param source - Original source product, image, or dataset.
     * @param id - Stable identifier of the target window, item, or request.
     * @returns Locate copies of one saved region within the current link
     * group.
     */
    function copies(source: ImageWindow, id: string) {
        return windows.value.filter(
            widget =>
                (widget === source || (source.linked && widget.linked)) &&
                widget.polygons?.some(polygon => polygon.id === id)
        );
    }

    /**
     * Rename matching copies atomically, rejecting conflicts before any
     * library changes.
     *
     * @param source - Original source product, image, or dataset.
     * @param id - Stable identifier of the target window, item, or request.
     * @param value - Untrusted or current value to validate or transform.
     */
    function rename(source: ImageWindow, id: string, value: string) {
        const name = value.trim();
        const targets = copies(source, id);
        if (
            !name ||
            name.length > 80 ||
            targets.some(widget =>
                widget.polygons?.some(
                    polygon =>
                        polygon.id !== id &&
                        polygon.name.toLowerCase() === name.toLowerCase()
                )
            )
        ) {
            throw new Error(
                "Use a unique polygon name of 1–80 characters in every linked image."
            );
        }
        for (const widget of targets) {
            widget.polygons!.find(polygon => polygon.id === id)!.name = name;
        }
    }

    /**
     * Delete matching linked copies and cancel outstanding statistics for
     * active selections.
     *
     * @param source - Original source product, image, or dataset.
     * @param id - Stable identifier of the target window, item, or request.
     * @param clear - Clear used by remove.
     */
    async function remove(
        source: ImageWindow,
        id: string,
        clear: (widget: ImageWindow) => Promise<void>
    ) {
        const targets = copies(source, id);
        const selected = targets.filter(
            widget => widget.activePolygonId === id
        );
        for (const widget of targets) {
            widget.polygons = widget.polygons!.filter(
                polygon => polygon.id !== id
            );
        }
        await Promise.all(selected.map(clear));
    }

    watch(
        () =>
            windows.value.some(
                widget =>
                    widget.id === draft.value?.sourceId &&
                    widget.linked &&
                    widget.polygonDrawing
            ),
        valid => {
            if (!valid) {
                draft.value = undefined;
            }
        }
    );

    return { preview, previewFor, commit, members, rename, remove, setMode };
}
