import { ref, type Ref } from "vue";
import type { ImageWindow } from "@/types/image-window";
import {
    DEFAULT_IMAGE_VIEW,
    isImageLinkView,
    type ImageLinkPoint,
    type ImageLinkView
} from "@/types/image-link";

/** Maintain one explicitly selected group; receivers never re-emit navigation changes. */
export function useLinkedImages(windows: Ref<ImageWindow[]>) {
    const linkedCursor = ref<ImageLinkPoint & { sourceId: number }>();

    /** Join the existing view or leave the group without moving the image. */
    function toggleLink(widget: ImageWindow) {
        if (widget.linked) {
            widget.linked = false;
            updateCursor(widget, undefined);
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

    return { linkedCursor, toggleLink, updateView, updateCursor };
}
