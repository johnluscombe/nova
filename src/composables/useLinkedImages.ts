import { ref, watch, type Ref } from "vue";
import type { LinkedSlicePreview, SliceSelection } from "@/types/slice";
import { sliceFraction, supportsLinkedSlice } from "@/utils/linked-slices";
import type { ImageWindow } from "@/types/image-window";
import {
    DEFAULT_IMAGE_VIEW,
    isImageLinkView,
    type ImageLinkPoint,
    type ImageLinkView
} from "@/types/image-link";

/** Maintain one explicitly selected group; receivers never re-emit navigation changes. */
export function useLinkedImages(windows: Ref<ImageWindow[]>) {
    const linkedPixel = ref<ImageLinkPoint & { sourceId: number }>();
    const linkedSlice = ref<LinkedSlicePreview>();
    const linkedCursor = ref<ImageLinkPoint & { sourceId: number }>();

    /** Join the existing view or leave the group without moving the image. */
    function toggleLink(widget: ImageWindow) {
        if (widget.linked) {
            widget.linked = false;
            updateCursor(widget, undefined);
            updateSlice(widget, undefined);
            updatePixel(widget, undefined);
            return;
        }
        const peer = windows.value.find(
            item => item !== widget && item.linked && !item.graph
        );
        widget.navigation = {
            ...(peer?.navigation ?? widget.navigation ?? DEFAULT_IMAGE_VIEW)
        };
        widget.linked = true;
    }

    /** Broadcast an immutable view to linked source images, including minimized windows. */
    function updateView(widget: ImageWindow, view: ImageLinkView) {
        if (!isImageLinkView(view)) {
            return;
        }
        for (const target of windows.value) {
            if (
                target === widget ||
                (widget.linked && target.linked && !target.graph)
            ) {
                target.navigation = { ...view };
            }
        }
    }

    /** Keep hover position transient and ignore a stale leave from another source. */
    function updateCursor(
        widget: ImageWindow,
        point: ImageLinkPoint | undefined
    ) {
        if (!point) {
            if (linkedCursor.value?.sourceId === widget.id) {
                linkedCursor.value = undefined;
            }
        } else if (widget.linked) {
            linkedCursor.value = { ...point, sourceId: widget.id };
        }
    }

    /** Share inspection only from ready scientific images with Pixel Values enabled. */
    function updatePixel(
        widget: ImageWindow,
        point: ImageLinkPoint | undefined
    ) {
        if (!point) {
            if (linkedPixel.value?.sourceId === widget.id) {
                linkedPixel.value = undefined;
            }
        } else if (
            widget.linked &&
            widget.pixelValuesEnabled &&
            supportsLinkedSlice(widget)
        ) {
            linkedPixel.value = { ...point, sourceId: widget.id };
        }
    }

    /** Broadcast selector previews; ignore stale blur/leave events from another linked image. */
    function updateSlice(
        widget: ImageWindow,
        selection: SliceSelection | undefined
    ) {
        if (!selection) {
            if (linkedSlice.value?.sourceId === widget.id) {
                linkedSlice.value = undefined;
            }
        } else if (widget.linked && supportsLinkedSlice(widget)) {
            linkedSlice.value = {
                ...selection,
                fraction: sliceFraction(widget.image, selection),
                sourceId: widget.id
            };
        }
    }

    watch(
        () =>
            windows.value.some(
                widget =>
                    widget.id === linkedSlice.value?.sourceId &&
                    widget.linked &&
                    supportsLinkedSlice(widget)
            ),
        valid => {
            if (!valid) {
                linkedSlice.value = undefined;
            }
        }
    );

    watch(
        () =>
            windows.value.some(
                widget =>
                    widget.id === linkedPixel.value?.sourceId &&
                    widget.linked &&
                    widget.pixelValuesEnabled &&
                    supportsLinkedSlice(widget)
            ),
        valid => {
            if (!valid) {
                linkedPixel.value = undefined;
            }
        }
    );

    return {
        linkedCursor,
        linkedPixel,
        updatePixel,
        linkedSlice,
        toggleLink,
        updateView,
        updateCursor,
        updateSlice
    };
}
