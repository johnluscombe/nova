/** Drawing primitives offered by the standard-image editor. */
export type DrawingShape = "brush" | "line" | "rectangle" | "ellipse";

/** Settings captured when a new mark starts; changing them affects subsequent marks. */
export interface DrawingSettings {
    shape: DrawingShape;

    width: number;

    outline: boolean;

    outlineColor: string;

    fill: boolean;

    fillColor: string;
}

/** Source-pixel point shared by preview and full-resolution output. */
export interface DrawingPoint {
    x: number;

    y: number;
}

/** One ordered paint or erase operation in original source coordinates. */
export interface DrawingMark {
    shape: DrawingShape | "erase";

    width: number;

    outlineColor: string;

    fillColor?: string;

    points: DrawingPoint[];
}

/**
 * Neutral drawing setup with a visible outline and optional shape fill.
 *
 * @returns Independent default stroke and fill settings.
 */
export function defaultDrawingSettings(): DrawingSettings {
    return {
        shape: "brush",
        width: 5,
        outline: true,
        outlineColor: "#ff0000",
        fill: false,
        fillColor: "#ffffff"
    };
}
