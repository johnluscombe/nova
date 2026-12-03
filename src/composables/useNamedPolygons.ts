import { computed, ref, type Ref } from "vue";
import type { ImageWindow } from "@/types/image-window";
import { validatePolygon } from "@/types/region";
import type { PolygonPoint } from "@nova/plugin-sdk";

/** Manage per-window polygon libraries; statistics and workspace saving stay with the workspace. */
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

    /** Store each newly closed polygon with a stable ID and an unused default name. */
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
        if (polygons.length >= 256) {
            throw new Error(
                "This image has 256 saved polygons. Delete one before drawing another."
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

    /** Restore source vertices and recompute statistics using the image's current scaling/band. */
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

    /** Rename one entry, keeping saved names bounded and unique within its image. */
    function rename(id: string, value: string) {
        const polygons = manager.value?.polygons ?? [];
        const polygon = polygons.find(polygon => polygon.id === id);
        const name = value.trim();
        if (!polygon) {
            return;
        }
        if (
            !name ||
            name.length > 80 ||
            polygons.some(
                other =>
                    other.id !== id &&
                    other.name.toLowerCase() === name.toLowerCase()
            )
        ) {
            error.value = "Use a unique polygon name of 1–80 characters.";
            return;
        }
        polygon.name = name;
        error.value = "";
    }

    /** Remove one saved polygon; deleting the active entry also clears its statistics selection. */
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
