import { ref, type Ref } from "vue";
import type { ImageInfo } from "@/types/image";
import type { ImageWindow } from "@/types/image-window";
import { EditHistory } from "@/utils/edit-history";

/** Applied history stores file references rather than retaining full-resolution pixel buffers. */
interface ImageEditReference {
    path: string;

    name: string;
}

/**
 * Maintain session-local, independent histories for image windows; failed
 * restores leave history intact.
 *
 * @param windows - Reactive image windows owned by the current workspace.
 * @param restore - Callback restoring the selected image or saved snapshot.
 * @returns Reactive state and actions for image edit history.
 */
export function useImageEditHistory(
    windows: Ref<ImageWindow[]>,
    restore: (widget: ImageWindow, image: ImageInfo, name: string) => void
) {
    let histories = new WeakMap<ImageWindow, EditHistory<ImageEditReference>>();
    const revision = ref(0);

    /**
     * Read reactive availability while retaining garbage-collectable
     * per-window history.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @returns Reactive availability while retaining garbage-collectable
     * per-window history.
     */
    function state(widget: ImageWindow | undefined) {
        void revision.value;
        const history = widget && histories.get(widget);
        return { canUndo: !!history?.canUndo, canRedo: !!history?.canRedo };
    }

    /**
     * Record only completed edits; a new edit after undo starts a new branch.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param next - Next state or source value being considered.
     * @param name - Display name or stable key used to identify the target.
     */
    function record(widget: ImageWindow, next: ImageInfo, name: string) {
        let history = histories.get(widget);
        if (!history) {
            history = new EditHistory({
                path: widget.image.path,
                name: widget.image.name
            });
            histories.set(widget, history);
        }
        history.commit({ path: next.path, name });
        revision.value++;
    }

    /**
     * Reload the adjacent working file and commit the history move only after
     * success.
     *
     * @param widget - Workspace window whose state is being read or updated.
     * @param direction - Requested movement, dimension, or history direction.
     */
    async function move(widget: ImageWindow, direction: "undo" | "redo") {
        const history = histories.get(widget);
        const target = history?.peek(direction);
        if (!history || !target || widget.loading) {
            return;
        }
        const source = widget.image;
        widget.loading = true;
        delete widget.error;
        try {
            const image = await window.images!.open(undefined, target.path);
            if (!image) {
                throw new Error("Unable to restore the image edit.");
            }
            if (!windows.value.includes(widget) || widget.image !== source) {
                return;
            }
            restore(widget, image, target.name);
            history.move(direction);
            revision.value++;
        } catch (cause) {
            if (windows.value.includes(widget)) {
                widget.error =
                    cause instanceof Error ? cause.message : String(cause);
            }
        } finally {
            widget.loading = false;
        }
    }

    /** Workspace replacement starts a new editing session. */
    function clear() {
        histories = new WeakMap();
        revision.value++;
    }

    return { state, record, move, clear };
}
