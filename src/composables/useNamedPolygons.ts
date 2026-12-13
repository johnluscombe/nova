import { computed, ref, type Ref } from "vue";
import type { PolygonPoint } from "@nova/plugin-sdk";
import {
    MAX_NAMED_POLYGONS,
    MAX_POLYGON_NAME_LENGTH
} from "../constants/polygons";
import type { ImageWindow } from "@/types/image-window";
import { validatePolygon } from "@/types/region";

/**
 * Manage per-window polygon libraries; statistics and workspace saving stay
 * with the workspace.
 *
 * @param windows - Reactive image windows owned by the current workspace.
 * @param activeWidget - Computed active workspace window, including its
 * loading state.
 * @param refreshRegion - Callback recomputing source statistics for the
 * selected polygon.
 * @param clearRegion - Callback clearing region state and restoring
 * whole-image analysis.
 * @returns Reactive state and actions for named polygons.
 */
export function useNamedPolygons(
    windows: Ref<ImageWindow[]>,
    activeWidget: Ref<ImageWindow | undefined>,
    refreshRegion: (widget: ImageWindow) => Promise<void>,
    clearRegion: (widget?: ImageWindow) => Promise<void>
) {
    const managerId = ref<number>();
    const error = ref("");

    const manager = computed(() =>
        windows.value.find(widget => widget.id === managerId.value)
    );

    /** Show the active image's library without changing the selected polygon. */
    function open() {
        error.value = "";
        managerId.value = activeWidget.value?.id;
        const widget = manager.value;
        if (widget?.region && !widget.activePolygonId) {
            try {
                record(widget, widget.region);
            } catch (cause) {
                error.value =
                    cause instanceof Error ? cause.message : String(cause);
            }
        }
    }

    /**
     * Store each newly closed polygon with a stable ID and an unused default
     * name.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param points - Ordered points in the operation’s source coordinate
     * system.
     * @param identity - Stable workspace or runtime identity.
     */
    function record(
        widget: ImageWindow,
        points: PolygonPoint[],
        identity?: { id: string; name: string }
    ) {
        const existing =
            identity &&
            widget.polygons?.find(polygon => polygon.id === identity.id);
        if (existing) {
            existing.points = points.map(point => ({ ...point }));
            widget.activePolygonId = existing.id;
            return;
        }
        const polygons = (widget.polygons ??= []);
        if (polygons.length >= MAX_NAMED_POLYGONS) {
            throw new Error(
                `This image has ${MAX_NAMED_POLYGONS} saved polygons. Delete one before drawing another.`
            );
        }
        let index = polygons.length + 1;
        while (
            polygons.some(
                polygon => polygon.name.toLowerCase() === `polygon ${index}`
            )
        ) {
            index++;
        }

        const polygon = {
            id: identity?.id ?? crypto.randomUUID(),
            name:
                identity &&
                !polygons.some(
                    polygon =>
                        polygon.name.toLowerCase() ===
                        identity.name.toLowerCase()
                )
                    ? identity.name
                    : `Polygon ${index}`,
            points: points.map(point => ({ ...point }))
        };
        polygons.push(polygon);
        widget.activePolygonId = polygon.id;
    }

    /**
     * Restore source vertices and recompute statistics using the image's
     * current scaling/band.
     *
     * @param id - Stable identifier of the target window, item, or request.
     */
    function select(id: string) {
        const widget = manager.value;
        const polygon = widget?.polygons?.find(polygon => polygon.id === id);
        if (!widget || !polygon) {
            return;
        }
        try {
            widget.region = validatePolygon(
                polygon.points,
                widget.image.width ?? Number.MAX_SAFE_INTEGER,
                widget.image.height ?? Number.MAX_SAFE_INTEGER
            );
            widget.activePolygonId = id;
            widget.polygonDrawing = false;
            widget.cropping = false;
            widget.statisticsOpen = true;
            error.value = "";
            void refreshRegion(widget);
        } catch (cause) {
            error.value =
                cause instanceof Error ? cause.message : String(cause);
        }
    }

    /**
     * Rename one entry, keeping saved names bounded and unique within its
     * image.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param value - Untrusted or current value to validate or transform.
     */
    function rename(id: string, value: string) {
        const polygons = manager.value?.polygons ?? [];
        const polygon = polygons.find(polygon => polygon.id === id);
        const name = value.trim();
        if (!polygon) {
            return;
        }
        if (
            !name ||
            name.length > MAX_POLYGON_NAME_LENGTH ||
            polygons.some(
                other =>
                    other.id !== id &&
                    other.name.toLowerCase() === name.toLowerCase()
            )
        ) {
            error.value = `Use a unique polygon name of 1–${MAX_POLYGON_NAME_LENGTH} characters.`;
            return;
        }
        polygon.name = name;
        error.value = "";
    }

    /**
     * Remove one saved polygon; deleting the active entry also clears its
     * statistics selection.
     *
     * @param id - Stable identifier of the target window, item, or request.
     */
    async function remove(id: string) {
        const widget = manager.value;
        if (!widget) {
            return;
        }
        widget.polygons = (widget.polygons ?? []).filter(
            polygon => polygon.id !== id
        );
        if (widget.activePolygonId === id) {
            await clearRegion(widget);
        }
        error.value = "";
    }

    return {
        manager,
        error,
        open,
        record,
        select,
        rename,
        remove,
        close: () => {
            managerId.value = undefined;
        }
    };
}
