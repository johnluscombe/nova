import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    watch,
    type Ref
} from "vue";

/** Fit-relative navigation for an editing preview, independent of exported pixels and edit history. */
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
    const fitScale = computed(() =>
        imageWidth.value &&
        imageHeight.value &&
        width.value > 16 &&
        height.value > 16
            ? Math.min(
                  1,
                  (width.value - 16) / imageWidth.value,
                  (height.value - 16) / imageHeight.value
              )
            : 0
    );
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
                4_000_000 / Math.max(1, imageWidth.value * imageHeight.value)
            )
        )
    );

    /** Restore the complete image, centered within the measured viewport. */
    function fit() {
        zoom.value = 1;
        centerX.value = centerY.value = 0.5;
        panMode.value = false;
    }

    /** Zoom around a normalized viewport point instead of resizing the image output. */
    function changeZoom(
        next: number,
        x = width.value / 2,
        y = height.value / 2
    ) {
        if (blocked() || !fitScale.value) {
            return;
        }
        next = Math.max(1, Math.min(64, next));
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

    /** Wheel navigation anchors zoom to the current pointer location. */
    function wheel(event: WheelEvent) {
        if (blocked() || !viewport.value) {
            return;
        }
        event.preventDefault();
        const bounds = viewport.value.getBoundingClientRect();
        changeZoom(
            zoom.value *
                Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.005),
            event.clientX - bounds.left,
            event.clientY - bounds.top
        );
    }

    /** Capture pan gestures before they reach painting or background sampling handlers. */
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

    /** Pan in normalized image coordinates, keeping painting coordinates unchanged. */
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

    /** End only this pointer's navigation gesture and keep it out of editing handlers. */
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

    /** Offer keyboard zoom, fit, and pan without overriding editing shortcuts. */
    function keyboard(event: KeyboardEvent) {
        if (blocked() || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        if (["+", "="].includes(event.key)) {
            changeZoom(zoom.value * 1.25);
        } else if (event.key === "-") {
            changeZoom(zoom.value / 1.25);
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
                            ? -0.05
                            : event.key === "ArrowRight"
                              ? 0.05
                              : 0)
                )
            );
            centerY.value = Math.max(
                0,
                Math.min(
                    1,
                    centerY.value +
                        (event.key === "ArrowUp"
                            ? -0.05
                            : event.key === "ArrowDown"
                              ? 0.05
                              : 0)
                )
            );
        } else {
            return;
        }
        event.preventDefault();
    }

    /** Dialog portals may create the viewport after the owning component has mounted. */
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
