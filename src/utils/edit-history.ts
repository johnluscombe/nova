import { DEFAULT_EDIT_HISTORY_LIMIT } from "../constants/image-editing";

/** Bounded immutable snapshots with linear undo/redo and branching after a new edit. */
export class EditHistory<T> {
    private states: T[];
    private index = 0;

    private readonly limit: number;

    constructor(initial: T, limit = DEFAULT_EDIT_HISTORY_LIMIT) {
        this.limit = limit;
        this.states = [structuredClone(initial)];
    }

    /**
     * Whether a previous edit can be restored.
     *
     * @returns Whether a previous edit can be restored.
     */
    get canUndo(): boolean {
        return this.index > 0;
    }

    /**
     * Whether an undone edit can be reapplied.
     *
     * @returns Whether an undone edit can be reapplied.
     */
    get canRedo(): boolean {
        return this.index < this.states.length - 1;
    }

    /**
     * Inspect an adjacent snapshot without consuming it before asynchronous
     * work succeeds.
     *
     * @param direction - Requested movement, dimension, or history direction.
     * @returns A detached adjacent snapshot, or undefined at the history
     * boundary.
     */
    peek(direction: "undo" | "redo"): T | undefined {
        const index = this.index + (direction === "undo" ? -1 : 1);
        if (index >= 0 && index < this.states.length) {
            return structuredClone(this.states[index]!);
        }
        return undefined;
    }

    /**
     * Test equality without exposing mutable snapshots to callers.
     *
     * @param state - Current or persisted state being validated or applied.
     * @returns Whether the supplied snapshot equals the current history state.
     */
    matches(state: T): boolean {
        return (
            JSON.stringify(state) === JSON.stringify(this.states[this.index])
        );
    }

    /**
     * Add a changed snapshot, discard stale redo states, and cap retained
     * history.
     *
     * @param state - Current or persisted state being validated or applied.
     * @returns True when a changed snapshot was added; false for an unchanged
     * state.
     */
    commit(state: T): boolean {
        if (this.matches(state)) {
            return false;
        }
        this.states = this.states.slice(0, this.index + 1);
        this.states.push(structuredClone(state));
        if (this.states.length > this.limit + 1) {
            this.states.shift();
        }
        this.index = this.states.length - 1;
        return true;
    }

    /**
     * Move only after the caller has successfully restored the selected
     * snapshot.
     *
     * @param direction - Requested movement, dimension, or history direction.
     * @returns The restored adjacent snapshot, or undefined when movement is
     * unavailable.
     */
    move(direction: "undo" | "redo"): T | undefined {
        const state = this.peek(direction);
        if (state !== undefined) {
            this.index += direction === "undo" ? -1 : 1;
        }
        return state;
    }
}

/**
 * Resolve conventional shortcuts while preserving native text-field undo/redo
 * behavior.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @returns Resolved conventional shortcuts while preserving native text-field
 * undo/redo behavior.
 */
export function undoShortcut(
    event: KeyboardEvent
): "undo" | "redo" | undefined {
    const target = event.target;
    if (
        event.defaultPrevented ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
    ) {
        return;
    }
    if (
        target instanceof Element &&
        target.closest(
            'input, textarea, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="spinbutton"]'
        )
    ) {
        return;
    }
    const key = event.key.toLowerCase();
    if (key === "z") {
        return event.shiftKey ? "redo" : "undo";
    }
    if (key === "y" && !event.shiftKey) {
        return "redo";
    }
}
