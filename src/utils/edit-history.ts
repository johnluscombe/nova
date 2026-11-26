/** Bounded immutable snapshots with linear undo/redo and branching after a new edit. */
export class EditHistory<T> {
    private states: T[];
    private index = 0;

    private readonly limit: number;

    constructor(initial: T, limit = 50) {
        this.limit = limit;
        this.states = [structuredClone(initial)];
    }

    /** Whether a previous edit can be restored. */
    get canUndo(): boolean {
        return this.index > 0;
    }

    /** Whether an undone edit can be reapplied. */
    get canRedo(): boolean {
        return this.index < this.states.length - 1;
    }

    /** Inspect an adjacent snapshot without consuming it before asynchronous work succeeds. */
    peek(direction: "undo" | "redo"): T | undefined {
        const index = this.index + (direction === "undo" ? -1 : 1);
        return index >= 0 && index < this.states.length
            ? structuredClone(this.states[index]!)
            : undefined;
    }

    /** Test equality without exposing mutable snapshots to callers. */
    matches(state: T): boolean {
        return (
            JSON.stringify(state) === JSON.stringify(this.states[this.index])
        );
    }

    /** Add a changed snapshot, discard stale redo states, and cap retained history. */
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

    /** Move only after the caller has successfully restored the selected snapshot. */
    move(direction: "undo" | "redo"): T | undefined {
        const state = this.peek(direction);
        if (state !== undefined) {
            this.index += direction === "undo" ? -1 : 1;
        }
        return state;
    }
}

/** Resolve conventional shortcuts while preserving native text-field undo/redo behavior. */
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
