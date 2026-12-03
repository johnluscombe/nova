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
 */
export function fitWindow(rect: WindowRect, bounds: CanvasSize): WindowRect {
    const width = Math.min(Math.max(260, rect.width), bounds.width);
    const height = Math.min(Math.max(180, rect.height), bounds.height);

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
            Math.min(260, bounds.width),
            Math.min(width + dx, bounds.width - x)
        );
    }

    if (edge.includes("s")) {
        height = Math.max(
            Math.min(180, bounds.height),
            Math.min(height + dy, bounds.height - y)
        );
    }

    if (edge.includes("w")) {
        x = Math.max(0, Math.min(x + dx, right - Math.min(260, bounds.width)));
        width = right - x;
    }

    if (edge.includes("n")) {
        y = Math.max(
            0,
            Math.min(y + dy, bottom - Math.min(180, bounds.height))
        );
        height = bottom - y;
    }

    return { x, y, width, height };
}

/** A normalized workspace region that follows canvas resizing, including half-window snaps. */
export type WindowRegion = WindowRect;

/** Validate normalized arrangement geometry stored in a workspace. */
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
        rect.x + rect.width <= 1.00000001 &&
        rect.y + rect.height <= 1.00000001
    );
}

/** Convert an arrangement region to exact workspace pixels without imposing overlapping minimum sizes. */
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

/** Equal workspace halves used by ribbon commands and drag previews. */
export function halfRegion(side: "left" | "right"): WindowRegion {
    return { x: side === "left" ? 0 : 0.5, y: 0, width: 0.5, height: 1 };
}

/** Produce a compact grid, filling each row without leaving a blank last-row cell. */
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

/** Snap only when a deliberately dragged window reaches or crosses an actual workspace edge. */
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
    const deliberate = 12;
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
