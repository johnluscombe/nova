import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test("portrait adjustment previews fit completely, zoom and pan independently, and Fit recenters", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "portrait.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="4000"><rect width="2000" height="4000" fill="navy"/><rect y="3900" width="2000" height="100" fill="yellow"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");
    await clickRibbon(page, "Draw");

    const dialog = page.getByRole("dialog");
    const canvas = dialog.getByLabel("Image editing preview");
    const viewport = dialog.getByRole("region", {
        name: "Image preview viewport",
        exact: true
    });

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();

    await canvas.hover();

    const fits = () =>
        canvas.evaluate(el => {
            const rect = el.getBoundingClientRect(),
                area = el.parentElement!.getBoundingClientRect();
            return (
                rect.left >= area.left &&
                rect.top >= area.top &&
                rect.right <= area.right &&
                rect.bottom <= area.bottom
            );
        });

    await expect.poll(fits).toBe(true);

    const fitted = (await canvas.boundingBox())!;

    expect(fitted.width / fitted.height).toBeCloseTo(0.5, 2);

    await dialog
        .getByRole("button", { name: "Zoom in preview", exact: true })
        .click();

    await expect(
        dialog.getByLabel("Preview zoom level", { exact: true })
    ).toHaveText("125%");

    await expect
        .poll(async () => (await canvas.boundingBox())!.height)
        .toBeGreaterThan(fitted.height);
    await dialog
        .getByRole("button", { name: "Pan preview", exact: true })
        .click();

    const before = (await canvas.boundingBox())!;
    const bounds = (await viewport.boundingBox())!;

    await page.mouse.move(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2
    );
    await page.mouse.down();
    await page.mouse.move(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2 + 40,
        { steps: 3 }
    );
    await page.mouse.up();
    await expect
        .poll(async () => (await canvas.boundingBox())!.y)
        .toBeGreaterThan(before.y + 20);
    await dialog
        .getByRole("button", { name: "Fit preview", exact: true })
        .click();

    await expect.poll(fits).toBe(true);
    await expect(
        dialog.getByLabel("Preview zoom level", { exact: true })
    ).toHaveText("100%");
    await expect(
        dialog.getByRole("button", { name: "Pan preview", exact: true })
    ).toHaveAttribute("aria-pressed", "false");
    await expect(
        dialog.getByRole("button", { name: "Undo", exact: true })
    ).toBeDisabled();

    await dialog
        .getByRole("button", { name: "Actual Size", exact: true })
        .click();
    await expect
        .poll(async () => (await canvas.boundingBox())!.width)
        .toBeCloseTo(2000, 0);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("drawing while zoomed preserves source coordinates and full-size output", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "zoom-draw.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="white"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");
    await clickRibbon(page, "Draw");

    const dialog = page.getByRole("dialog");
    const canvas = dialog.getByLabel("Image editing preview");

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();

    await dialog
        .getByRole("button", { name: "Zoom in preview", exact: true })
        .click();
    await canvas.hover();

    const bounds = (await canvas.boundingBox())!;

    await page.mouse.move(
        bounds.x + (bounds.width * 20) / 160,
        bounds.y + (bounds.height * 20) / 120
    );
    await page.mouse.down();
    await page.mouse.move(
        bounds.x + (bounds.width * 60) / 160,
        bounds.y + (bounds.height * 20) / 120,
        { steps: 4 }
    );
    await page.mouse.up();
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(dialog).toHaveCount(0);

    const image = page.getByRole("img", { name: "zoom-draw.svg", exact: true });

    await expect
        .poll(() =>
            image.evaluate((el: HTMLImageElement) => {
                const canvas = document.createElement("canvas");
                canvas.width = el.naturalWidth;
                canvas.height = el.naturalHeight;
                const context = canvas.getContext("2d")!;
                context.drawImage(el, 0, 0);
                return {
                    width: canvas.width,
                    height: canvas.height,
                    pixel: [...context.getImageData(40, 20, 1, 1).data]
                };
            })
        )
        .toEqual({ width: 160, height: 120, pixel: [255, 0, 0, 255] });
});
