import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test("comparison supports wipe, swapping, shared zoom and independent source windows", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const compare = page.getByRole("button", { name: "Compare", exact: true });

    await expect(compare).toBeDisabled();

    for (const [name, color] of [
        ["before", "red"],
        ["after", "blue"]
    ]) {
        const file = path.join(profile, `${name}.svg`);

        await writeFile(
            file,
            `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="${color}"/></svg>`
        );
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        await expect(
            page
                .getByRole("article", { name: `${name}.svg`, exact: true })
                .getByRole("img")
        ).toBeVisible();
    }

    await clickRibbon(page, "Compare");

    const dialog = page.getByRole("region", {
        name: "Image comparison",
        exact: true
    });

    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".comparison-left img")).toHaveAttribute(
        "alt",
        "after.svg"
    );
    await expect(dialog.locator(".comparison-right img")).toHaveAttribute(
        "alt",
        "before.svg"
    );

    const handle = dialog.getByRole("slider", {
        name: "Drag comparison divider",
        exact: true
    });

    await handle.press("End");

    await expect(handle).toHaveAttribute("aria-valuenow", "100");

    await handle.press("Home");

    await expect(handle).toHaveAttribute("aria-valuenow", "0");

    await handle.press("ArrowRight");

    await expect(handle).toHaveAttribute("aria-valuenow", "1");

    const stage = dialog.locator(".comparison-stage");

    await handle.hover();

    const bounds = (await stage.boundingBox())!;

    await page.mouse.down();
    await page.mouse.move(
        bounds.x + bounds.width * 0.7,
        bounds.y + bounds.height / 2
    );
    await page.mouse.up();

    await expect(handle).toHaveAttribute("aria-valuenow", "70");

    await dialog
        .getByRole("button", { name: "Swap comparison images", exact: true })
        .click();

    await expect(dialog.locator(".comparison-left img")).toHaveAttribute(
        "alt",
        "before.svg"
    );

    await dialog
        .getByRole("combobox", { name: "Left image", exact: true })
        .click();
    await page.getByRole("option", { name: /after.svg/ }).click();

    await expect(dialog.locator(".comparison-left img")).toHaveAttribute(
        "alt",
        "after.svg"
    );
    await expect(dialog.locator(".comparison-right img")).toHaveAttribute(
        "alt",
        "before.svg"
    );

    await dialog
        .getByRole("button", { name: "Side by Side", exact: true })
        .click();

    await expect(handle).toHaveCount(0);

    await dialog.locator(".comparison-left .slice-viewport").hover();
    await page.mouse.wheel(0, -100);
    await expect
        .poll(() =>
            dialog
                .locator(".slice-viewport")
                .evaluateAll(elements =>
                    elements.map(el => Number(el.getAttribute("data-zoom")))
                )
        )
        .toEqual([Math.exp(0.5), Math.exp(0.5)]);
    await dialog.getByRole("button", { name: "Fit", exact: true }).click();

    await expect(dialog.locator('.slice-viewport[data-zoom="1"]')).toHaveCount(
        2
    );

    await dialog
        .getByRole("button", { name: "Close comparison", exact: true })
        .click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(2);
    await expect(page.locator('.slice-viewport[data-zoom="1"]')).toHaveCount(2);
});
