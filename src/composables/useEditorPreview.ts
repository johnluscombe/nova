import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    watch,
    type Ref
} from "vue";
import {
    MAX_EDITOR_PREVIEW_ZOOM,
    ZOOM_STEP_FACTOR,
    MAX_ZOOM_WHEEL_DELTA,
    WHEEL_ZOOM_SENSITIVITY,
    KEYBOARD_PAN_FRACTION
} from "../constants/image-view";

/** Inset on the combined viewport edges, in CSS pixels. */
const PREVIEW_VIEWPORT_INSET_PX = 16;
/** Keep zoomed editing previews bounded; exported pixels retain full source size. */
const MAX_PREVIEW_PIXELS = 4_000_000;

/**
 * Fit-relative navigation for an editing preview, independent of exported
 * pixels and edit history.
 *
 * @param viewport - Reactive reference to the image viewport element.
 * @param imageWidth - Source image width in pixels.
 * @param imageHeight - Source image height in pixels.
 * @param blocked - Getter indicating whether image interaction is temporarily
 * unavailable.
 * @returns Reactive state and actions for editor preview.
 */
export function useEditorPreview(
    viewport: Ref<HTMLDivElement | undefined>,
    imageWidth: Ref<number>,
    imageHeight: Ref<number>,
    blocked: () => boolean
) {
    const width = ref(0),
        height = ref(0);
    const zoom = ref(1),
        centerX = ref(0.5),
        centerY = ref(0.5);
    const panMode = ref(false);
    let observer: ResizeObserver | undefined;
    let pan:
        | { id: number; x: number; y: number; centerX: number; centerY: number }
        | undefined;

    const fitScale = computed(() => {
        if (
            imageWidth.value &&
            imageHeight.value &&
            width.value > PREVIEW_VIEWPORT_INSET_PX &&
            height.value > PREVIEW_VIEWPORT_INSET_PX
        ) {
            return Math.min(
                1,
                (width.value - PREVIEW_VIEWPORT_INSET_PX) / imageWidth.value,
                (height.value - PREVIEW_VIEWPORT_INSET_PX) / imageHeight.value
            );
        }
        return 0;
    });

    const displayWidth = computed(
        () => imageWidth.value * fitScale.value * zoom.value
    );

    const displayHeight = computed(
        () => imageHeight.value * fitScale.value * zoom.value
    );

    const canvasStyle = computed(() => ({
        width: `${displayWidth.value}px`,
        height: `${displayHeight.value}px`,
        left: `${width.value / 2 - centerX.value * displayWidth.value}px`,
        top: `${height.value / 2 - centerY.value * displayHeight.value}px`
    }));

    // Grow preview detail with zoom while bounding allocation; Apply still renders at full output size.
    const renderScale = computed(() =>
        Math.min(
            1,
            fitScale.value * zoom.value,
            Math.sqrt(
                MAX_PREVIEW_PIXELS /
                    Math.max(1, imageWidth.value * imageHeight.value)
            )
        )
    );

    /** Restore the complete image, centered within the measured viewport. */
    function fit() {
        zoom.value = 1;
        centerX.value = centerY.value = 0.5;
        panMode.value = false;
    }

    /**
     * Zoom around a normalized viewport point instead of resizing the image
     * output.
     *
     * @param next - Next state or source value being considered.
     * @param x - Horizontal position in the operation’s coordinate system.
     * @param y - Vertical position in the operation’s coordinate system.
     */
    function changeZoom(
        next: number,
        x = width.value / 2,
        y = height.value / 2
    ) {
        if (blocked() || !fitScale.value) {
            return;
        }
        next = Math.max(1, Math.min(MAX_EDITOR_PREVIEW_ZOOM, next));
        if (next === 1) {
            fit();
            return;
        }
        const pointX =
            centerX.value + (x - width.value / 2) / displayWidth.value;
        const pointY =
            centerY.value + (y - height.value / 2) / displayHeight.value;
        const ratio = next / zoom.value;
        centerX.value = Math.max(
            0,
            Math.min(
                1,
                pointX - (x - width.value / 2) / (displayWidth.value * ratio)
            )
        );
        centerY.value = Math.max(
            0,
            Math.min(
                1,
                pointY - (y - height.value / 2) / (displayHeight.value * ratio)
            )
        );
        zoom.value = next;
    }

    /** Display source output pixels at their native CSS-pixel size when possible. */
    function actualSize() {
        if (fitScale.value) {
            changeZoom(1 / fitScale.value);
        }
    }

    /**
     * Wheel navigation anchors zoom to the current pointer location.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function wheel(event: WheelEvent) {
        if (blocked() || !viewport.value) {
            return;
        }
        event.preventDefault();
        const bounds = viewport.value.getBoundingClientRect();
        changeZoom(
            zoom.value *
                Math.exp(
                    -Math.max(
                        -MAX_ZOOM_WHEEL_DELTA,
                        Math.min(MAX_ZOOM_WHEEL_DELTA, event.deltaY)
                    ) * WHEEL_ZOOM_SENSITIVITY
                ),
            event.clientX - bounds.left,
            event.clientY - bounds.top
        );
    }

    /**
     * Capture pan gestures before they reach painting or background sampling
     * handlers.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function startPan(event: PointerEvent) {
        if (
            blocked() ||
            zoom.value === 1 ||
            !(event.button === 1 || (panMode.value && event.button === 0))
        ) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        viewport.value?.focus({ preventScroll: true });
        viewport.value?.setPointerCapture(event.pointerId);
        pan = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            centerX: centerX.value,
            centerY: centerY.value
        };
    }

    /**
     * Pan in normalized image coordinates, keeping painting coordinates
     * unchanged.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function movePan(event: PointerEvent) {
        if (!pan || pan.id !== event.pointerId) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        centerX.value = Math.max(
            0,
            Math.min(
                1,
                pan.centerX - (event.clientX - pan.x) / displayWidth.value
            )
        );
        centerY.value = Math.max(
            0,
            Math.min(
                1,
                pan.centerY - (event.clientY - pan.y) / displayHeight.value
            )
        );
    }

    /**
     * End only this pointer's navigation gesture and keep it out of editing
     * handlers.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function endPan(event: PointerEvent) {
        if (!pan || pan.id !== event.pointerId) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        pan = undefined;
        if (viewport.value?.hasPointerCapture(event.pointerId)) {
            viewport.value.releasePointerCapture(event.pointerId);
        }
    }

    /**
     * Offer keyboard zoom, fit, and pan without overriding editing shortcuts.
     *
     * @param event - Native event associated with the interaction or IPC
     * request.
     */
    function keyboard(event: KeyboardEvent) {
        if (blocked() || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        if (["+", "="].includes(event.key)) {
            changeZoom(zoom.value * ZOOM_STEP_FACTOR);
        } else if (event.key === "-") {
            changeZoom(zoom.value / ZOOM_STEP_FACTOR);
        } else if (["0", "Home"].includes(event.key)) {
            fit();
        } else if (
            zoom.value > 1 &&
            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                event.key
            )
        ) {
            centerX.value = Math.max(
                0,
                Math.min(
                    1,
                    centerX.value +
                        (event.key === "ArrowLeft"
                            ? -KEYBOARD_PAN_FRACTION
                            : event.key === "ArrowRight"
                              ? KEYBOARD_PAN_FRACTION
                              : 0)
                )
            );

            centerY.value = Math.max(
                0,
                Math.min(
                    1,
                    centerY.value +
                        (event.key === "ArrowUp"
                            ? -KEYBOARD_PAN_FRACTION
                            : event.key === "ArrowDown"
                              ? KEYBOARD_PAN_FRACTION
                              : 0)
                )
            );
        } else {
            return;
        }
        event.preventDefault();
    }

    /**
     * Dialog portals may create the viewport after the owning component has
     * mounted.
     *
     * @param element - Element used by observe viewport.
     * @param previous - Previous state or source value before the change.
     */
    function observeViewport(
        element: HTMLDivElement | undefined,
        previous?: HTMLDivElement
    ) {
        if (previous) {
            observer?.unobserve(previous);
        }
        if (element && observer) {
            width.value = element.clientWidth;
            height.value = element.clientHeight;
            observer.observe(element);
        }
    }

    watch(viewport, observeViewport);

    onMounted(() => {
        observer = new ResizeObserver(entries => {
            const size = entries[0]?.contentRect;
            if (size) {
                width.value = size.width;
                height.value = size.height;
            }
        });
        observeViewport(viewport.value);
    });

    onBeforeUnmount(() => {
        observer?.disconnect();
        pan = undefined;
    });

    return {
        zoom,
        panMode,
        canvasStyle,
        renderScale,
        fit,
        changeZoom,
        actualSize,
        wheel,
        startPan,
        movePan,
        endPan,
        keyboard,
        cancelPan: () => {
            pan = undefined;
        }
    };
}
