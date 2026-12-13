import type { DrawingMark } from "@/types/image-drawing";

/**
 * Paint ordered source-coordinate operations; erasing also affects earlier
 * drawing marks.
 *
 * @param context - Host services and workspace callbacks required by this
 * operation.
 * @param marks - Marks used by render drawing.
 */
export function renderDrawing(
    context: CanvasRenderingContext2D,
    marks: DrawingMark[]
): void {
    context.save();
    context.lineCap = context.lineJoin = "round";
    for (const mark of marks) {
        const first = mark.points[0];
        if (!first) {
            continue;
        }
        const last = mark.points.at(-1)!;
        context.globalCompositeOperation =
            mark.shape === "erase" ? "destination-out" : "source-over";
        context.strokeStyle = mark.outlineColor;
        context.fillStyle = mark.fillColor ?? mark.outlineColor;
        context.lineWidth = Math.max(1, mark.width);
        context.beginPath();
        if (mark.shape === "brush" || mark.shape === "erase") {
            // A click is a dot, and a drag extends it into a continuous round brush stroke.
            context.arc(first.x, first.y, mark.width / 2, 0, Math.PI * 2);
            context.fill();
            context.beginPath();
            context.moveTo(first.x, first.y);
            for (const point of mark.points.slice(1)) {
                context.lineTo(point.x, point.y);
            }
            context.stroke();
        } else if (mark.shape === "line") {
            context.moveTo(first.x, first.y);
            context.lineTo(last.x, last.y);
            context.stroke();
        } else {
            const left = Math.min(first.x, last.x),
                top = Math.min(first.y, last.y);
            const width = Math.abs(last.x - first.x),
                height = Math.abs(last.y - first.y);
            if (mark.shape === "rectangle") {
                context.rect(left, top, width, height);
            } else {
                context.ellipse(
                    left + width / 2,
                    top + height / 2,
                    width / 2,
                    height / 2,
                    0,
                    0,
                    Math.PI * 2
                );
            }
            if (mark.fillColor) {
                context.fill();
            }
            if (mark.width > 0) {
                context.stroke();
            }
        }
    }
    context.restore();
}
