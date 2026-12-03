import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import path from "node:path";
import { writeFile } from "node:fs/promises";

const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("applied edits support per-window keyboard undo, redo and branching", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "history.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="40" height="40" fill="red"/><rect x="40" width="40" height="40" fill="blue"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", { name: "history.svg", exact: true });
    const size = () =>
        image.evaluate((img: HTMLImageElement) => [
            img.naturalWidth,
            img.naturalHeight
        ]);

    await clickRibbon(page, "Rotate Right");

    await expect.poll(size).toEqual([40, 80]);
    await expect(
        page.getByRole("button", { name: "Undo", exact: true })
    ).toBeEnabled();

    await page.keyboard.press(`${modifier}+z`);

    await expect.poll(size).toEqual([80, 40]);
    await expect(
        page.getByRole("button", { name: "Redo", exact: true })
    ).toBeEnabled();

    await page.keyboard.press(`${modifier}+Shift+z`);

    await expect.poll(size).toEqual([40, 80]);

    const rotated = await image.getAttribute("src");

    await clickRibbon(page, "Flip Horizontal");

    await expect(image).not.toHaveAttribute("src", rotated!);

    const flipped = await image.getAttribute("src");

    await page.keyboard.press(`${modifier}+z`);

    await expect(image).toHaveAttribute("src", rotated!);

    await page.keyboard.press("Control+y");

    await expect(image).toHaveAttribute("src", flipped!);

    await page.keyboard.press(`${modifier}+z`);

    await expect(image).toHaveAttribute("src", rotated!);

    await clickRibbon(page, "Rotate Left");

    await expect.poll(size).toEqual([80, 40]);
    await expect(
        page.getByRole("button", { name: "Redo", exact: true })
    ).toBeDisabled();

    const second = path.join(profile, "independent.svg");

    await writeFile(
        second,
        '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="white"/></svg>'
    );
    await chooseFile(application, second);
    await clickRibbon(page, "Add Image");
    await page.getByRole("tab", { name: "Image", exact: true }).click();

    await expect(
        page.getByRole("button", { name: "Undo", exact: true })
    ).toBeDisabled();
    await expect(
        page.getByRole("button", { name: "Redo", exact: true })
    ).toBeDisabled();
});

test("dialog shortcuts undo drawing and control adjustments before Apply, then applied Undo restores the source", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "dialog-history.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="white"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", {
        name: "dialog-history.svg",
        exact: true
    });
    const original = await image.getAttribute("src");

    await clickRibbon(page, "Draw");

    const dialog = page.getByRole("dialog");
    const canvas = dialog.getByLabel("Image editing preview");

    await expect(
        dialog.getByRole("button", { name: "Apply", exact: true })
    ).toBeEnabled();

    await canvas.hover();

    const bounds = (await canvas.boundingBox())!;

    await page.mouse.move(bounds.x + 20, bounds.y + 20);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 60, bounds.y + 20, { steps: 4 });
    await page.mouse.up();

    const pixel = () =>
        canvas.evaluate((el: HTMLCanvasElement) => [
            ...el.getContext("2d")!.getImageData(40, 20, 1, 1).data
        ]);

    await expect.poll(pixel).toEqual([255, 0, 0, 255]);

    await page.keyboard.press(`${modifier}+z`);

    await expect.poll(pixel).toEqual([255, 255, 255, 255]);
    await expect(
        dialog.getByRole("button", { name: "Redo", exact: true })
    ).toBeEnabled();

    await page.keyboard.press(`${modifier}+Shift+z`);

    await expect.poll(pixel).toEqual([255, 0, 0, 255]);

    await dialog.getByLabel("Editing tool", { exact: true }).click();
    await page
        .getByRole("option", { name: "Transparency", exact: true })
        .click();
    await dialog
        .getByRole("slider", { name: "Image opacity", exact: true })
        .focus();
    await page.keyboard.press("Home");

    await expect.poll(async () => (await pixel())[3]).toBe(0);

    await page.keyboard.press(`${modifier}+z`);

    await expect.poll(pixel).toEqual([255, 0, 0, 255]);

    await page.keyboard.press("Control+y");

    await expect.poll(async () => (await pixel())[3]).toBe(0);

    await dialog.getByRole("button", { name: "Undo", exact: true }).click();

    await expect.poll(pixel).toEqual([255, 0, 0, 255]);

    await dialog.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(image).not.toHaveAttribute("src", original!);

    await page.getByRole("tab", { name: "Image", exact: true }).click();
    await clickRibbon(page, "Undo");

    await expect(image).toHaveAttribute("src", original!);

    await page.keyboard.press(`${modifier}+Shift+z`);

    await expect(image).not.toHaveAttribute("src", original!);
});
