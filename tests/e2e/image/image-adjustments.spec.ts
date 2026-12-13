import { writeFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import type { Page, Locator } from "@playwright/test";

/**
 * Choose an adjustment from the standard-image ribbon menu.
 *
 * @param page - Playwright page displaying the application under test.
 * @param name - Display name or stable key used to identify the target.
 */
async function openTool(page: Page, name: string) {
    await page.getByRole("tab", { name: "Image", exact: true }).click();
    if (["Resize", "Erase"].includes(name)) {
        await page.getByRole("button", { name, exact: true }).click();
    } else {
        await page.getByRole("button", { name: "Adjust", exact: true }).click();
        await page.getByRole("menuitem", { name, exact: true }).click();
    }
    await expect(
        page
            .getByRole("dialog")
            .getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();
}

/**
 * Sample rendered RGBA at a source pixel after waiting for the PNG decoder.
 *
 * @param image - Source image information and its current viewing state.
 * @param x - Horizontal position in the operation’s coordinate system.
 * @param y - Vertical position in the operation’s coordinate system.
 * @returns Sample rendered RGBA at a source pixel after waiting for the PNG
 * decoder.
 */
async function sample(image: Locator, x: number, y: number) {
    return image.evaluate(
        (element: HTMLImageElement, point) => {
            const canvas = document.createElement("canvas");
            canvas.width = element.naturalWidth;
            canvas.height = element.naturalHeight;
            const context = canvas.getContext("2d")!;
            context.drawImage(element, 0, 0);
            return [...context.getImageData(point.x, point.y, 1, 1).data];
        },
        { x, y }
    );
}

/**
 * Apply a dialog edit and wait for its replacement image rather than a stale
 * title match.
 *
 * @param page - Playwright page displaying the application under test.
 * @param image - Source image information and its current viewing state.
 */
async function apply(page: Page, image: Locator) {
    const old = await image.getAttribute("src");
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Apply", exact: true })
        .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(image).not.toHaveAttribute("src", old!);
    await expect(page.getByRole("article")).toHaveCount(1);
}

test("background removal, erasing and opacity preserve alpha and persist in one window", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const source = path.join(profile, "adjust.png");
    const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 80;
        canvas.height = 40;
        const context = canvas.getContext("2d")!;
        context.fillStyle = "white";
        context.fillRect(0, 0, 80, 40);
        context.fillStyle = "red";
        context.fillRect(40, 0, 40, 40);
        return canvas.toDataURL().split(",")[1]!;
    });

    await writeFile(source, Buffer.from(png, "base64"));
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", { name: "adjust.png", exact: true });

    await openTool(page, "Remove Background");
    await apply(page, image);

    await expect.poll(() => sample(image, 10, 20)).toEqual([0, 0, 0, 0]);
    await expect.poll(() => sample(image, 60, 20)).toEqual([255, 0, 0, 255]);

    await openTool(page, "Erase");

    const dialog = page.getByRole("dialog");

    await dialog
        .getByLabel("Brush size (source pixels)", { exact: true })
        .fill("12");

    const preview = dialog.getByLabel("Image editing preview");

    await preview.click({ position: { x: 60, y: 20 } });

    await expect(
        dialog.getByRole("button", { name: "Undo Stroke", exact: true })
    ).toBeEnabled();

    await dialog
        .getByRole("button", { name: "Undo Stroke", exact: true })
        .click();

    await expect(
        dialog.getByRole("button", { name: "Undo Stroke", exact: true })
    ).toBeDisabled();

    await preview.click({ position: { x: 60, y: 20 } });
    await apply(page, image);

    await expect.poll(() => sample(image, 60, 20)).toEqual([0, 0, 0, 0]);
    await expect.poll(() => sample(image, 45, 5)).toEqual([255, 0, 0, 255]);

    await openTool(page, "Transparency");
    await dialog
        .getByRole("slider", { name: "Image opacity", exact: true })
        .focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await apply(page, image);

    await expect.poll(async () => (await sample(image, 45, 5))[3]).toBe(3);

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "New");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(image).toBeVisible();
    await expect.poll(async () => (await sample(image, 45, 5))[3]).toBe(3);
});

test("SVG resize upscales to PNG in place and adjustment sessions support reset and cancel", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const source = path.join(profile, "resize.svg");

    await writeFile(
        source,
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#804020"/></svg>'
    );
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", { name: "resize.svg", exact: true });

    await openTool(page, "Resize");

    const dialog = page.getByRole("dialog");

    await dialog
        .getByRole("button", { name: "2× original", exact: true })
        .click();

    await expect(
        dialog.getByLabel("Width (pixels)", { exact: true })
    ).toHaveValue("160");
    await expect(
        dialog.getByLabel("Height (pixels)", { exact: true })
    ).toHaveValue("80");

    await dialog.getByLabel("Width (pixels)", { exact: true }).fill("17000");

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeDisabled();

    await dialog
        .getByRole("button", { name: "Reset All", exact: true })
        .click();
    await dialog
        .getByRole("button", { name: "2× original", exact: true })
        .click();
    await apply(page, image);
    await expect
        .poll(() =>
            image.evaluate((img: HTMLImageElement) => [
                img.naturalWidth,
                img.naturalHeight
            ])
        )
        .toEqual([160, 80]);

    const previous = await image.getAttribute("src");

    await openTool(page, "Brightness");
    await dialog
        .getByRole("slider", { name: "Brightness adjustment", exact: true })
        .focus();
    await page.keyboard.press("End");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(image).toHaveAttribute("src", previous!);

    await openTool(page, "Artistic Effects");
    await dialog.getByLabel("Artistic effect", { exact: true }).click();
    await page.getByRole("option", { name: "Invert", exact: true }).click();
    await apply(page, image);
    await expect
        .poll(() => sample(image, 20, 20))
        .toEqual([127, 191, 223, 255]);
});
