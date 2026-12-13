import { ref } from "vue";
import type { ImageWindow } from "@/types/image-window";
import {
    defaultVideoAppearance,
    isVideoAppearance,
    type VideoAppearance
} from "@/types/video-view";
import { EditHistory } from "@/utils/edit-history";

/**
 * Keep lightweight, independent display histories for video windows.
 *
 * @returns Reactive state and actions for video history.
 */
export function useVideoHistory() {
    let histories = new WeakMap<ImageWindow, EditHistory<VideoAppearance>>();
    const revision = ref(0);

    /**
     * Expose availability reactively without retaining closed windows.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @returns Availability reactively without retaining closed windows.
     */
    function state(widget: ImageWindow | undefined) {
        void revision.value;
        const history = widget && histories.get(widget);
        return { canUndo: !!history?.canUndo, canRedo: !!history?.canRedo };
    }

    /**
     * Commit a display adjustment and invalidate an abandoned redo branch.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param view - Current pan, zoom, and linked-image view state.
     */
    function change(widget: ImageWindow, view: VideoAppearance) {
        if (!isVideoAppearance(view)) {
            return;
        }
        let history = histories.get(widget);
        if (!history) {
            history = new EditHistory({
                ...(widget.videoAppearance ?? defaultVideoAppearance())
            });
            histories.set(widget, history);
        }
        history.commit({ ...view });
        widget.videoAppearance = { ...view };
        revision.value++;
    }

    /**
     * Restore a previous display configuration without seeking or reloading
     * the stream.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param direction - Requested movement, dimension, or history direction.
     */
    function move(widget: ImageWindow, direction: "undo" | "redo") {
        const view = histories.get(widget)?.move(direction);
        if (view) {
            widget.videoAppearance = view;
        }
        revision.value++;
    }

    /** Reopening a workspace restores settings with a fresh history. */
    function clear() {
        histories = new WeakMap();
        revision.value++;
    }

    return { state, change, move, clear };
}
