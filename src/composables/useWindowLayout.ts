import { computed, ref, type Ref } from "vue";
import {
    MIN_WIDGET_WIDTH_PX,
    MIN_WIDGET_HEIGHT_PX,
    CASCADE_OFFSET_PX
} from "../constants/window-layout";
import type { ImageWindow } from "@/types/image-window";
import type {
    WindowArrangement,
    WindowLayoutState,
    WindowSnapTarget
} from "@/types/window-layout";
import {
    fitWindow,
    halfRegion,
    regionRect,
    tileRegions,
    type CanvasSize,
    type WindowRect,
    type WindowRegion
} from "@/utils/window-geometry";

/** Cascaded windows occupy this fraction of the available workspace extent. */
const CASCADE_WINDOW_FRACTION = 0.7;

/** Reversible geometry-only snapshot; source images and navigation remain independent. */
interface LayoutSnapshot {
    id: number;

    rect: WindowRect;

    placement?: WindowRegion;

    restoreRect?: WindowRect;

    maximized: boolean;

    minimized: boolean;

    z: number;
}

/**
 * Arrange arbitrary image, graph, and video windows without altering their
 * content or links.
 *
 * @param windows - Reactive image windows owned by the current workspace.
 * @param active - Getter for the currently active image window.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @param activate - Callback selecting and raising a workspace window.
 * @returns Reactive state and actions for window layout.
 */
export function useWindowLayout(
    windows: Ref<ImageWindow[]>,
    active: Ref<ImageWindow | undefined>,
    bounds: CanvasSize,
    activate: (widget: ImageWindow) => void
) {
    const previous = ref<LayoutSnapshot[]>();

    const visible = computed(() =>
        windows.value.filter(widget => !widget.minimized)
    );

    /**
     * Prefer a linked partner, including a minimized one, then the most
     * recently used visible window.
     *
     * @returns Selected a linked partner, including a minimized one, then the
     * most recently used visible window.
     */
    function pair() {
        const first =
            active.value ?? [...visible.value].sort((a, b) => b.z - a.z)[0];
        if (!first) {
            return [];
        }
        const others = windows.value
            .filter(widget => widget !== first)
            .sort((a, b) => b.z - a.z);

        const second =
            (first.linked
                ? others.find(widget => widget.linked && !widget.graph)
                : undefined) ?? others.find(widget => !widget.minimized);
        return second ? [first, second] : [];
    }

    const state = computed<WindowLayoutState>(() => ({
        hasWindows: !!windows.value.length,
        hasVisible: !!visible.value.length,
        hasActive: !!active.value,
        canPair: pair().length === 2,
        canRestoreWindow: !!(
            active.value?.placement || active.value?.maximized
        ),
        canRestoreLayout: !!previous.value,
        hasMinimized: windows.value.some(widget => widget.minimized)
    }));

    /** Save one complete arrangement so the user can return to it after tiling or snapping. */
    function remember() {
        previous.value = windows.value.map(widget => ({
            id: widget.id,
            rect: { ...widget.rect },
            ...(widget.placement && { placement: { ...widget.placement } }),
            ...(widget.restoreRect && {
                restoreRect: { ...widget.restoreRect }
            }),
            maximized: widget.maximized,
            minimized: widget.minimized,
            z: widget.z
        }));
    }

    /**
     * Install a responsive arrangement region while retaining the original
     * free-window rectangle.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param placement - Placement used by place.
     */
    function place(widget: ImageWindow, placement: WindowRegion) {
        if (!widget.placement) {
            widget.restoreRect = { ...widget.rect };
        }
        widget.placement = { ...placement };
        widget.rect = regionRect(placement, bounds);
        widget.maximized = false;
        widget.minimized = false;
    }

    /**
     * Snap one selected window; used by both the ribbon and drag-to-edge
     * gestures.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param side - Side used by snap.
     */
    function snap(widget: ImageWindow, side: WindowSnapTarget) {
        if (!bounds.width || !bounds.height) {
            return;
        }
        remember();
        if (side === "maximize") {
            widget.maximized = true;
            widget.minimized = false;
        } else {
            place(widget, halfRegion(side));
        }
        activate(widget);
    }

    /** Restore saved rectangles and focus the foremost visible window. */
    function restoreLayout() {
        if (!previous.value) {
            return;
        }
        const saved = previous.value;
        previous.value = undefined;
        for (const entry of saved) {
            const widget = windows.value.find(item => item.id === entry.id);
            if (!widget) {
                continue;
            }

            Object.assign(widget, {
                rect: entry.placement
                    ? regionRect(entry.placement, bounds)
                    : fitWindow(entry.rect, bounds),
                maximized: entry.maximized,
                minimized: entry.minimized,
                z: entry.z
            });
            if (entry.placement) {
                widget.placement = { ...entry.placement };
            } else {
                delete widget.placement;
            }
            if (entry.restoreRect) {
                widget.restoreRect = { ...entry.restoreRect };
            } else {
                delete widget.restoreRect;
            }
        }
        const top = [...visible.value].sort((a, b) => b.z - a.z)[0];
        if (top) {
            activate(top);
        }
    }

    /**
     * Offset visible windows while keeping their title bars reachable.
     * @param targets - Windows in their current stacking order.
     */
    function cascade(targets: ImageWindow[]) {
        const width = Math.min(
            bounds.width,
            Math.max(
                MIN_WIDGET_WIDTH_PX,
                bounds.width * CASCADE_WINDOW_FRACTION
            )
        );
        const height = Math.min(
            bounds.height,
            Math.max(
                MIN_WIDGET_HEIGHT_PX,
                bounds.height * CASCADE_WINDOW_FRACTION
            )
        );
        const steps = Math.max(
            1,
            Math.floor(
                Math.min(
                    (bounds.width - width) / CASCADE_OFFSET_PX,
                    (bounds.height - height) / CASCADE_OFFSET_PX
                )
            ) + 1
        );
        targets.forEach((widget, index) => {
            delete widget.placement;
            delete widget.restoreRect;
            widget.maximized = false;
            widget.rect = fitWindow(
                {
                    x: (index % steps) * CASCADE_OFFSET_PX,
                    y: (index % steps) * CASCADE_OFFSET_PX,
                    width,
                    height
                },
                bounds
            );
            activate(widget);
        });
    }

    /**
     * Execute a menu command with predictable active-window and
     * minimized-window behavior.
     *
     * @param action - Requested application or window action.
     */
    function arrange(action: WindowArrangement) {
        if (!bounds.width || !bounds.height || !windows.value.length) {
            return;
        }
        if (action === "restore-layout") {
            restoreLayout();
            return;
        }
        if (action === "left" || action === "right" || action === "maximize") {
            if (active.value) {
                snap(active.value, action);
            }
            return;
        }
        const targets = [...visible.value].sort((a, b) => a.z - b.z);
        const selected = active.value;
        if (action === "pair") {
            const [first, second] = pair();
            if (!first || !second) {
                return;
            }
            remember();
            place(first, halfRegion("left"));
            place(second, halfRegion("right"));
            activate(second);
            activate(first);
            return;
        }
        if (action === "restore-window") {
            if (!selected || (!selected.placement && !selected.maximized)) {
                return;
            }
            remember();
            selected.rect = fitWindow(
                selected.restoreRect ?? selected.rect,
                bounds
            );
            delete selected.placement;
            delete selected.restoreRect;
            selected.maximized = false;
            return;
        }
        remember();
        if (action === "minimize-all") {
            for (const widget of targets) {
                widget.minimized = true;
            }
            return;
        }
        if (action === "restore-all") {
            for (const widget of windows.value) {
                widget.minimized = false;
            }
            const top = [...windows.value].sort((a, b) => b.z - a.z)[0];
            if (top) {
                activate(top);
            }
            return;
        }
        if (action === "tile") {
            const regions = tileRegions(targets.length, bounds);
            targets.forEach((widget, index) => place(widget, regions[index]!));
        } else if (action === "cascade") {
            cascade(targets);
        }

        if (selected) {
            activate(selected);
        }
    }

    /** Discard layout history when changing workspaces. */
    function clear() {
        previous.value = undefined;
    }

    return { state, arrange, snap, clear };
}
