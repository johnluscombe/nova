/** Home ribbon arrangement commands, applied to the current workspace only. */
export type WindowArrangement =
    | "tile"
    | "cascade"
    | "pair"
    | "left"
    | "right"
    | "maximize"
    | "restore-window"
    | "restore-layout"
    | "minimize-all"
    | "restore-all";

/** Arrangement availability independent of image/video-specific ribbon capabilities. */
export interface WindowLayoutState {
    hasWindows: boolean;

    hasVisible: boolean;

    hasActive: boolean;

    canPair: boolean;

    canRestoreWindow: boolean;

    canRestoreLayout: boolean;

    hasMinimized: boolean;
}

/** Drag targets include full-workspace maximization at the top edge. */
export type WindowSnapTarget = "left" | "right" | "maximize";
