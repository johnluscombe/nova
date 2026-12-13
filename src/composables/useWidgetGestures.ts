import { onMounted, onBeforeUnmount, ref, type Ref } from "vue";
import type { ImageWindow } from "@/types/image-window";
import type { WindowSnapTarget } from "@/types/window-layout";
import {
    fitWindow,
    windowSnapTarget,
    regionRect,
    resizeWindow,
    type WindowRect,
    type CanvasSize
} from "@/utils/window-geometry";

/** Maximum vertical grab offset retained when dragging a maximized title bar. */
const MAX_TITLEBAR_GRAB_OFFSET_PX = 24;
/** Keyboard window movement uses a larger step while Shift is held. */
const KEYBOARD_MOVE_STEP_PX = 10;
const FAST_KEYBOARD_MOVE_STEP_PX = 40;

/**
 * Own pointer/keyboard geometry changes and resize observation for the
 * workspace canvas.
 *
 * @param canvas - Workspace or image canvas element used for source geometry.
 * @param windows - Reactive image windows owned by the current workspace.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @param activate - Callback selecting and raising a workspace window.
 * @param onChange - Callback publishing a completed state change.
 * @param onSnap - Callback committing a snapped workspace arrangement.
 * @returns Reactive state and actions for widget gestures.
 */
export function useWidgetGestures(
    canvas: Ref<HTMLDivElement | undefined>,
    windows: Ref<ImageWindow[]>,
    bounds: CanvasSize,
    activate: (widget: ImageWindow) => void,
    onChange: () => void,
    onSnap?: (widget: ImageWindow, side: WindowSnapTarget) => void
) {
    const snapPreview = ref<WindowSnapTarget>();
    let lastMove: PointerEvent | undefined;
    let observer: ResizeObserver | undefined;
    let gesture:
        | {
              widget: ImageWindow;

              pointerId: number;

              x: number;

              y: number;

              rect: WindowRect;

              action: string;
          }
        | undefined;

    /**
     * Capture a move or resize gesture and its initial pointer and window
     * coordinates.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     * @param widget - Workspace window whose state is being read or updated.
     * @param action - Requested application or window action.
     */
    function startGesture(
        event: PointerEvent,
        widget: ImageWindow,
        action: string
    ) {
        if (event.button !== 0 || (widget.maximized && action !== "move")) {
            return;
        }

        event.preventDefault();
        activate(widget);
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        lastMove = undefined;
        snapPreview.value = undefined;

        let rect;

        if (widget.maximized) {
            rect = { x: 0, y: 0, ...bounds };
        } else {
            if (widget.placement) {
                rect = regionRect(widget.placement, bounds);
            } else {
                rect = widget.rect;
            }
        }
        if (action !== "move") {
            delete widget.placement;
            delete widget.restoreRect;
        }
        gesture = {
            widget,
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            rect: { ...rect },
            action
        };
    }

    /**
     * Apply pointer movement to the captured gesture while constraining the
     * window to the canvas.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function moveGesture(event: PointerEvent) {
        if (!gesture || event.pointerId !== gesture.pointerId) {
            return;
        }

        if (event === lastMove) {
            return;
        }
        lastMove = event;
        if (event.type === "pointermove" && event.buttons === 0) {
            endGesture();
            return;
        }
        const { widget, action, x, y } = gesture;
        const dx = event.clientX - x;
        const dy = event.clientY - y;
        let rect = gesture.rect;
        if (action === "move" && (widget.placement || widget.maximized)) {
            if (Math.hypot(dx, dy) < 6) {
                return;
            }
            const canvasRect = canvas.value!.getBoundingClientRect();
            const restored = fitWindow(
                widget.restoreRect ?? widget.rect,
                bounds
            );
            const grab = Math.max(
                0,
                Math.min(1, (x - canvasRect.left - rect.x) / rect.width)
            );
            rect = {
                ...restored,
                x: x - canvasRect.left - restored.width * grab,
                y:
                    y -
                    canvasRect.top -
                    Math.min(
                        MAX_TITLEBAR_GRAB_OFFSET_PX,
                        Math.max(0, y - canvasRect.top - rect.y)
                    )
            };
            gesture.rect = rect;
            widget.maximized = false;
            delete widget.placement;
            delete widget.restoreRect;
        }

        widget.rect =
            action === "move"
                ? fitWindow({ ...rect, x: rect.x + dx, y: rect.y + dy }, bounds)
                : resizeWindow(rect, action, dx, dy, bounds);
        if (
            action === "move" &&
            onSnap &&
            Math.hypot(dx, dy) >= 6 &&
            canvas.value
        ) {
            snapPreview.value = windowSnapTarget(
                { ...rect, x: rect.x + dx, y: rect.y + dy },
                bounds,
                { x: dx, y: dy }
            );
        }
    }

    /**
     * Release the current gesture and publish the resulting window layout.
     *
     * @param cancelled - Getter indicating whether pending work was superseded
     * or cancelled.
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function endGesture(cancelled = false, event?: PointerEvent) {
        if (
            gesture &&
            event &&
            typeof event.pointerId === "number" &&
            event.pointerId !== gesture.pointerId
        ) {
            return;
        }
        if (
            gesture &&
            !cancelled &&
            event &&
            Number.isFinite(event.clientX) &&
            Number.isFinite(event.clientY)
        ) {
            moveGesture(event);
        }
        if (gesture) {
            const widget = gesture.widget;
            const side = snapPreview.value;
            gesture = undefined;
            lastMove = undefined;
            snapPreview.value = undefined;
            if (!cancelled && side) {
                onSnap?.(widget, side);
            }

            onChange();
        }
    }

    /**
     * Translate arrow-key input and modifiers into a keyboard movement
     * increment.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     * @returns Translate arrow-key input and modifiers into a keyboard
     * movement increment.
     */
    function keyboardDelta(event: KeyboardEvent) {
        let step;

        if (event.shiftKey) {
            step = FAST_KEYBOARD_MOVE_STEP_PX;
        } else {
            step = KEYBOARD_MOVE_STEP_PX;
        }

        return {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step]
        }[event.key];
    }

    /**
     * Move a focused widget title bar with arrow keys while keeping it inside
     * the canvas.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     * @param widget - Workspace window whose state is being read or updated.
     */
    function moveWithKeyboard(event: KeyboardEvent, widget: ImageWindow) {
        const delta = keyboardDelta(event);

        if (!delta || widget.maximized) {
            return;
        }

        event.preventDefault();
        delete widget.placement;
        delete widget.restoreRect;
        widget.rect = fitWindow(
            {
                ...widget.rect,
                x: widget.rect.x + delta[0]!,
                y: widget.rect.y + delta[1]!
            },
            bounds
        );
    }

    /**
     * Resize a focused widget edge with arrow keys while preserving its
     * minimum dimensions.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     * @param widget - Workspace window whose state is being read or updated.
     */
    function resizeWithKeyboard(event: KeyboardEvent, widget: ImageWindow) {
        const delta = keyboardDelta(event);

        if (!delta) {
            return;
        }

        event.preventDefault();
        delete widget.placement;
        delete widget.restoreRect;
        widget.rect = resizeWindow(
            widget.rect,
            "se",
            delta[0]!,
            delta[1]!,
            bounds
        );
    }

    /**
     * Finish even when capture is lost or the release lands outside the title
     * bar.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function releasePointer(event: PointerEvent) {
        endGesture(false, event);
    }

    /**
     * Cancellation must never commit a pending snap or maximize.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function cancelPointer(event: PointerEvent) {
        endGesture(true, event);
    }

    /** Clear stale drag state when the application loses focus. */
    function cancelGesture() {
        endGesture(true);
    }

    onMounted(() => {
        window.addEventListener("pointermove", moveGesture, true);
        window.addEventListener("pointerup", releasePointer, true);
        window.addEventListener("pointercancel", cancelPointer, true);
        window.addEventListener("blur", cancelGesture);
        observer = new ResizeObserver(entries => {
            const size = entries[0]?.contentRect;

            if (!size) {
                return;
            }

            bounds.width = size.width;
            bounds.height = size.height;
            endGesture(true);

            for (const widget of windows.value) {
                widget.rect = widget.placement
                    ? regionRect(widget.placement, bounds)
                    : fitWindow(widget.rect, bounds);
            }
        });

        if (canvas.value) {
            bounds.width = canvas.value.clientWidth;
            bounds.height = canvas.value.clientHeight;
            observer.observe(canvas.value);
        }
    });

    onBeforeUnmount(() => {
        window.removeEventListener("pointermove", moveGesture, true);
        window.removeEventListener("pointerup", releasePointer, true);
        window.removeEventListener("pointercancel", cancelPointer, true);
        window.removeEventListener("blur", cancelGesture);
        observer?.disconnect();
        endGesture(true);
    });

    return {
        snapPreview,
        startGesture,
        moveGesture,
        endGesture,
        moveWithKeyboard,
        resizeWithKeyboard,
        isGesturing: () => !!gesture
    };
}
