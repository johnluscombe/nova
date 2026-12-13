import {
    MIN_WIDGET_WIDTH_PX,
    MIN_WIDGET_HEIGHT_PX
} from "../constants/window-layout";

/** Permit only rounding-sized overflow when restoring normalized regions. */
const MAX_NORMALIZED_REGION_EDGE = 1.00000001;
/** Pointer travel required before an edge contact becomes a deliberate snap. */
const MIN_SNAP_DRAG_DISTANCE_PX = 12;

/** Widget position and size in CSS pixels relative to the workspace canvas. */
export interface WindowRect {
    x: number;

    y: number;

    width: number;

    height: number;
}

/**
 * Available workspace extent in CSS pixels, used to constrain widget geometry.
 */
export interface CanvasSize {
    width: number;

    height: number;
}

/**
 * Fit a window rectangle to the canvas while respecting the available
 * space.
 *
 * @param rect - Rectangle in the operation’s coordinate system.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @returns Window geometry constrained to the available workspace.
 */
export function fitWindow(rect: WindowRect, bounds: CanvasSize): WindowRect {
    const width = Math.min(
        Math.max(MIN_WIDGET_WIDTH_PX, rect.width),
        bounds.width
    );
    const height = Math.min(
        Math.max(MIN_WIDGET_HEIGHT_PX, rect.height),
        bounds.height
    );

    return {
        width,
        height,
        x: Math.max(0, Math.min(rect.x, bounds.width - width)),
        y: Math.max(0, Math.min(rect.y, bounds.height - height))
    };
}

/**
 * Resize a saved rectangle while respecting minimum size and canvas bounds.
 *
 * @param edge - Compass directions of the dragged handle, such as n, se, or
 * w.
 * @param dx - Horizontal pointer displacement in canvas CSS pixels.
 * @param dy - Vertical pointer displacement in canvas CSS pixels.
 * @returns A new rectangle; the original rectangle is not mutated.
 *
 * @param rect - Rectangle in the operation’s coordinate system.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 */
export function resizeWindow(
    rect: WindowRect,
    edge: string,
    dx: number,
    dy: number,
    bounds: CanvasSize
): WindowRect {
    let { x, y, width, height } = rect;
    const right = x + width;
    const bottom = y + height;

    if (edge.includes("e")) {
        width = Math.max(
            Math.min(MIN_WIDGET_WIDTH_PX, bounds.width),
            Math.min(width + dx, bounds.width - x)
        );
    }

    if (edge.includes("s")) {
        height = Math.max(
            Math.min(MIN_WIDGET_HEIGHT_PX, bounds.height),
            Math.min(height + dy, bounds.height - y)
        );
    }

    if (edge.includes("w")) {
        x = Math.max(
            0,
            Math.min(
                x + dx,
                right - Math.min(MIN_WIDGET_WIDTH_PX, bounds.width)
            )
        );
        width = right - x;
    }

    if (edge.includes("n")) {
        y = Math.max(
            0,
            Math.min(
                y + dy,
                bottom - Math.min(MIN_WIDGET_HEIGHT_PX, bounds.height)
            )
        );
        height = bottom - y;
    }

    return { x, y, width, height };
}

/** A normalized workspace region that follows canvas resizing, including half-window snaps. */
export type WindowRegion = WindowRect;

/**
 * Validate normalized arrangement geometry stored in a workspace.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Whether the persisted arrangement region is valid.
 */
export function isWindowRegion(value: unknown): value is WindowRegion {
    if (!value || typeof value !== "object") {
        return false;
    }
    const rect = value as WindowRegion;
    return (
        [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
        rect.x >= 0 &&
        rect.y >= 0 &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.x + rect.width <= MAX_NORMALIZED_REGION_EDGE &&
        rect.y + rect.height <= MAX_NORMALIZED_REGION_EDGE
    );
}

/**
 * Convert an arrangement region to exact workspace pixels without imposing
 * overlapping minimum sizes.
 *
 * @param region - Normalized arrangement region or selected source region.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @returns Arrangement geometry converted to exact workspace pixels.
 */
export function regionRect(
    region: WindowRegion,
    bounds: CanvasSize
): WindowRect {
    return {
        x: region.x * bounds.width,
        y: region.y * bounds.height,
        width: region.width * bounds.width,
        height: region.height * bounds.height
    };
}

/**
 * Equal workspace halves used by ribbon commands and drag previews.
 *
 * @param side - Side used by half region.
 * @returns The normalized workspace half selected by the command.
 */
export function halfRegion(side: "left" | "right"): WindowRegion {
    return { x: side === "left" ? 0 : 0.5, y: 0, width: 0.5, height: 1 };
}

/**
 * Produce a compact grid, filling each row without leaving a blank last-row
 * cell.
 *
 * @param count - Number of items or samples to process.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @returns Normalized regions covering the requested window arrangement.
 */
export function tileRegions(count: number, bounds: CanvasSize): WindowRegion[] {
    if (count < 1 || !bounds.width || !bounds.height) {
        return [];
    }

    const columns = Math.min(
        count,
        Math.max(
            1,
            count === 2
                ? bounds.width >= bounds.height
                    ? 2
                    : 1
                : Math.round(
                      Math.sqrt((count * bounds.width) / bounds.height / 1.5)
                  )
        )
    );
    const rows = Math.ceil(count / columns);
    return Array.from({ length: count }, (_, index) => {
        const row = Math.floor(index / columns);
        const rowCount = Math.min(columns, count - row * columns);
        return {
            x: (index % columns) / rowCount,
            y: row / rows,
            width: 1 / rowCount,
            height: 1 / rows
        };
    });
}

/**
 * Snap only when a deliberately dragged window reaches or crosses an actual
 * workspace edge.
 *
 * @param rect - Rectangle in the operation’s coordinate system.
 * @param bounds - Available drawing or workspace bounds in CSS pixels.
 * @param movement - Movement used by window snap target.
 * @returns Snap target reached by the deliberate drag, or undefined.
 */
export function windowSnapTarget(
    rect: WindowRect,
    bounds: CanvasSize,
    movement: { x: number; y: number }
): "left" | "right" | "maximize" | undefined {
    if (
        ![
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            movement.x,
            movement.y
        ].every(Number.isFinite) ||
        bounds.width <= 0 ||
        bounds.height <= 0 ||
        rect.width <= 0 ||
        rect.height <= 0
    ) {
        return;
    }
    const deliberate = MIN_SNAP_DRAG_DISTANCE_PX;
    const overlapsVertically =
        rect.y < bounds.height && rect.y + rect.height > 0;
    const left = overlapsVertically && movement.x <= -deliberate && rect.x <= 0;
    const right =
        overlapsVertically &&
        movement.x >= deliberate &&
        rect.x + rect.width >= bounds.width;
    const top =
        movement.y <= -deliberate &&
        rect.x < bounds.width &&
        rect.x + rect.width > 0 &&
        rect.y <= 0;
    // At corners, the main direction of the drag determines whether to snap or maximize.
    if (
        top &&
        (!(left || right) || Math.abs(movement.y) > Math.abs(movement.x))
    ) {
        return "maximize";
    }
    if (left) {
        return "left";
    }
    if (right) {
        return "right";
    }
    if (top) {
        return "maximize";
    }
}
