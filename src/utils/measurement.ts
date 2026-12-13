import type { ImageAxes, PolygonPoint } from "@nova/plugin-sdk";
import type { MeasurementTool } from "@/types/measurement";

/**
 * Measure in the image's orthogonal meter grid, falling back to source pixels
 * for other domains.
 *
 * @param tool - Tool used by measure image.
 * @param points - Ordered points in the operation’s source coordinate system.
 * @param axes - Coordinate mappings for the original source image.
 * @returns Distance, angle, or area in source meters or pixels.
 */
export function measureImage(
    tool: MeasurementTool,
    points: PolygonPoint[],
    axes?: ImageAxes
) {
    const metric =
        axes?.row.unit === "m" &&
        axes.column.unit === "m" &&
        !axes.row.values &&
        !axes.column.values;
    const xScale = metric ? axes.column.spacing : 1;
    const yScale = metric ? axes.row.spacing : 1;
    const unit = metric ? "m" : "px";
    // Subtract an anchor first to avoid cancellation at large source coordinates.
    const anchor = points[0];
    const coordinates = points.map(point => ({
        x: (point.column - (anchor?.column ?? 0)) * xScale,
        y: (point.row - (anchor?.row ?? 0)) * yScale
    }));
    if (tool === "distance" && coordinates.length === 2) {
        return {
            value: Math.hypot(coordinates[1]!.x, coordinates[1]!.y),
            unit
        };
    }
    if (tool === "angle" && coordinates.length === 3) {
        const [a, vertex, b] = coordinates;
        const ux = a!.x - vertex!.x,
            uy = a!.y - vertex!.y;
        const vx = b!.x - vertex!.x,
            vy = b!.y - vertex!.y;
        if (!Math.hypot(ux, uy) || !Math.hypot(vx, vy)) {
            return undefined;
        }
        return {
            value:
                (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) *
                    180) /
                Math.PI,
            unit: "°"
        };
    }
    if (tool === "area" && coordinates.length >= 3) {
        const twiceArea = coordinates.reduce((sum, point, i) => {
            const next = coordinates[(i + 1) % coordinates.length]!;
            return sum + point.x * next.y - next.x * point.y;
        }, 0);
        return { value: Math.abs(twiceArea) / 2, unit: `${unit}²` };
    }
    return undefined;
}
