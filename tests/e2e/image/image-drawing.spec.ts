import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import type { Locator, Page } from "@playwright/test";

/**
 * Drag in source coordinates on the current rendered preview.
 *
 * @param page - Playwright page displaying the application under test.
 * @param canvas - Workspace or image canvas element used for source geometry.
 * @param from - Original coordinate system or source value.
 * @param to - Destination coordinate system or target value.
 */
async function draw(
    page: Page,
    canvas: Locator,
    from: [number, number],
    to: [number, number]
) {
    await canvas.hover();
    const bounds = (await canvas.boundingBox())!;
    await page.mouse.move(bounds.x + from[0], bounds.y + from[1]);
    await page.mouse.down();
    await page.mouse.move(bounds.x + to[0], bounds.y + to[1], { steps: 4 });
    await page.mouse.up();
}

/**
 * Read exact RGBA from a preview canvas or a decoded image.
 *
 * @param element - Element used by pixel.
 * @param x - Horizontal position in the operation’s coordinate system.
 * @param y - Vertical position in the operation’s coordinate system.
 * @returns Exact RGBA from a preview canvas or a decoded image.
 */
async function pixel(element: Locator, x: number, y: number) {
    return element.evaluate(
        (target: HTMLCanvasElement | HTMLImageElement, point) => {
            let canvas: HTMLCanvasElement;
            if (target instanceof HTMLCanvasElement) {
                canvas = target;
            } else {
                canvas = document.createElement("canvas");
                canvas.width = target.naturalWidth;
                canvas.height = target.naturalHeight;
                canvas.getContext("2d")!.drawImage(target, 0, 0);
            }
            return [
                ...canvas.getContext("2d")!.getImageData(point.x, point.y, 1, 1)
                    .data
            ];
        },
        { x, y }
    );
}

/**
 * Switch controls while retaining unapplied drawing operations.
 *
 * @param page - Playwright page displaying the application under test.
 * @param label - Human-readable label displayed without interpreting it as
 * markup.
 * @param value - Untrusted or current value to validate or transform.
 */
async function choose(page: Page, label: string, value: string) {
    await page.getByRole("dialog").getByLabel(label, { exact: true }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
}

test("strokes, filled shapes, outlines and erasing compose in order and persist after resizing", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const source = path.join(profile, "drawing.svg");
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="white"/></svg>';

    await writeFile(source, svg);
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");
    await clickRibbon(page, "Draw");

    const dialog = page.getByRole("dialog");
    const canvas = dialog.getByLabel("Image editing preview");

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();

    await choose(page, "Drawing shape", "Rectangle");
    await dialog
        .getByLabel("Stroke width (source pixels)", { exact: true })
        .fill("4");
    await dialog.getByLabel("Outline color", { exact: true }).fill("#0000ff");
    await dialog
        .getByRole("checkbox", { name: "Shape fill", exact: true })
        .check();
    await dialog.getByLabel("Fill color", { exact: true }).fill("#00ff00");
    // Reverse dragging also produces the expected bounding box.
    await draw(page, canvas, [64, 48], [16, 16]);

    await expect.poll(() => pixel(canvas, 32, 32)).toEqual([0, 255, 0, 255]);
    await expect.poll(() => pixel(canvas, 16, 32)).toEqual([0, 0, 255, 255]);

    await choose(page, "Drawing shape", "Freehand");
    await dialog.getByLabel("Outline color", { exact: true }).fill("#ff0000");
    await dialog
        .getByLabel("Stroke width (source pixels)", { exact: true })
        .fill("8");
    await draw(page, canvas, [90, 20], [130, 20]);

    await expect.poll(() => pixel(canvas, 100, 20)).toEqual([255, 0, 0, 255]);

    await choose(page, "Drawing shape", "Line");
    await dialog.getByLabel("Outline color", { exact: true }).fill("#ffff00");
    await draw(page, canvas, [90, 38], [130, 38]);

    await expect.poll(() => pixel(canvas, 110, 38)).toEqual([255, 255, 0, 255]);

    await choose(page, "Drawing shape", "Ellipse");
    await dialog.getByLabel("Fill color", { exact: true }).fill("#ff00ff");
    await dialog
        .getByRole("checkbox", { name: "Shape outline", exact: true })
        .uncheck();
    await draw(page, canvas, [90, 60], [130, 100]);

    await expect.poll(() => pixel(canvas, 110, 80)).toEqual([255, 0, 255, 255]);

    await expect
        .poll(() => pixel(canvas, 91, 61))
        .toEqual([255, 255, 255, 255]);
    await dialog
        .getByRole("button", { name: "Undo Drawing", exact: true })
        .click();
    await expect
        .poll(() => pixel(canvas, 110, 80))
        .toEqual([255, 255, 255, 255]);

    await expect.poll(() => pixel(canvas, 32, 32)).toEqual([0, 255, 0, 255]);

    await draw(page, canvas, [90, 60], [130, 100]);

    await choose(page, "Editing tool", "Erase");
    await dialog
        .getByLabel("Brush size (source pixels)", { exact: true })
        .fill("14");
    await draw(page, canvas, [110, 20], [110, 20]);

    await expect.poll(() => pixel(canvas, 110, 20)).toEqual([0, 0, 0, 0]);

    await choose(page, "Editing tool", "Draw");
    await choose(page, "Drawing shape", "Freehand");
    await dialog.getByLabel("Outline color", { exact: true }).fill("#00ffff");
    await dialog
        .getByLabel("Stroke width (source pixels)", { exact: true })
        .fill("4");
    await draw(page, canvas, [110, 20], [110, 20]);

    await expect.poll(() => pixel(canvas, 110, 20)).toEqual([0, 255, 255, 255]);

    await choose(page, "Editing tool", "Resize");
    await dialog
        .getByRole("button", { name: "2× original", exact: true })
        .click();
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(dialog).toHaveCount(0);

    const image = page.getByRole("img", { name: "drawing.svg", exact: true });

    await expect.poll(() => pixel(image, 64, 64)).toEqual([0, 255, 0, 255]);
    await expect.poll(() => pixel(image, 220, 40)).toEqual([0, 255, 255, 255]);
    await expect.poll(() => pixel(image, 220, 160)).toEqual([255, 0, 255, 255]);
    await expect(page.getByRole("article")).toHaveCount(1);
    expect(await readFile(source, "utf8")).toBe(svg);

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "New");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(image).toBeVisible();
    await expect.poll(() => pixel(image, 64, 64)).toEqual([0, 255, 0, 255]);
});

test("clear, reset and cancel discard unapplied drawing", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const source = path.join(profile, "cancel.svg");

    await writeFile(
        source,
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="white"/></svg>'
    );
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", { name: "cancel.svg", exact: true });
    const original = await image.getAttribute("src");

    await clickRibbon(page, "Draw");

    const dialog = page.getByRole("dialog");
    const canvas = dialog.getByLabel("Image editing preview");

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();

    await draw(page, canvas, [20, 20], [60, 20]);

    await expect.poll(() => pixel(canvas, 40, 20)).toEqual([255, 0, 0, 255]);

    await dialog
        .getByRole("button", { name: "Clear Drawing", exact: true })
        .click();
    await expect
        .poll(() => pixel(canvas, 40, 20))
        .toEqual([255, 255, 255, 255]);
    await draw(page, canvas, [20, 20], [60, 20]);
    await dialog
        .getByRole("button", { name: "Reset All", exact: true })
        .click();
    await expect
        .poll(() => pixel(canvas, 40, 20))
        .toEqual([255, 255, 255, 255]);
    await draw(page, canvas, [20, 20], [60, 20]);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(image).toHaveAttribute("src", original!);
});
