import { test, expect } from "../support/fixtures";
import { previewPluginFiles } from "../support/preview-plugin";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({ pluginFiles: previewPluginFiles({ "50th percentile": 127.5 }) });

test("linked polygon drafts, saved selections and comparison statistics follow relative image grids", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);

    for (const [name, size, color] of [
        ["first", 8, "black"],
        ["second", 16, "white"]
    ] as const) {
        const file = path.join(profile, `${name}.preview`);

        await writeFile(
            file,
            `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="${color}"/></svg>`
        );
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const widget = page.getByRole("article", {
            name: `${name}.preview`,
            exact: true
        });

        await expect(
            widget.getByRole("img", { name: `${name}.preview`, exact: true })
        ).toBeVisible();

        await widget
            .getByRole("button", {
                name: `Link window ${name}.preview`,
                exact: true
            })
            .click();
    }

    const first = page.getByRole("article", {
        name: "first.preview",
        exact: true
    });
    const second = page.getByRole("article", {
        name: "second.preview",
        exact: true
    });

    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Arrange", exact: true }).click();

    const pair = page.getByRole("menuitem", {
        name: "Side by Side",
        exact: true
    });

    await pair.click();

    await expect(pair).toHaveCount(0);

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Polygon");

    await expect(first.locator(".polygon-hint")).toBeVisible();
    await expect(second.locator(".polygon-hint")).toBeVisible();

    await second
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });

    await expect(
        page.getByRole("button", { name: "Polygon", exact: true })
    ).toHaveAttribute("aria-pressed", "true");

    await clickRibbon(page, "Polygon");

    await expect(first.locator(".polygon-hint")).toHaveCount(0);
    await expect(second.locator(".polygon-hint")).toHaveCount(0);

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });

    const viewport = first.locator(".slice-viewport");

    for (const cancel of [true, false]) {
        await clickRibbon(page, "Polygon");

        const bounds = (await viewport.boundingBox())!;
        const scale = Math.min(bounds.width / 8, bounds.height / 8);
        const x = bounds.x + (bounds.width - 8 * scale) / 2;
        const y = bounds.y + (bounds.height - 8 * scale) / 2;

        for (const [column, row] of [
            [0.1, 0.1],
            [3.9, 0.1],
            [3.9, 7.9],
            [0.1, 7.9]
        ]) {
            await page.mouse.click(x + column! * scale, y + row! * scale);
        }

        await expect(first.locator(".draft-polygon")).toBeVisible();
        await expect(second.locator(".draft-polygon")).toBeVisible();

        await viewport.press(cancel ? "Escape" : "Enter");

        await expect(second.locator(".draft-polygon")).toHaveCount(0);
        await expect(first.locator(".polygon-hint")).toHaveCount(0);
        await expect(second.locator(".polygon-hint")).toHaveCount(0);
    }

    await expect(first.locator(".closed-polygon")).toBeVisible();
    await expect(second.locator(".closed-polygon")).toBeVisible();

    const stats = first.getByRole("table", {
        name: "Linked region statistics",
        exact: true
    });

    await expect(
        stats.getByRole("row").filter({ hasText: "first.preview" })
    ).toContainText("32");
    await expect(
        stats.getByRole("row").filter({ hasText: "first.preview" })
    ).toContainText("0");
    await expect(
        stats.getByRole("row").filter({ hasText: "second.preview" })
    ).toContainText("128");
    await expect(
        stats.getByRole("row").filter({ hasText: "second.preview" })
    ).toContainText("255");

    await clickRibbon(page, "Polygons");

    const dialog = page.getByRole("dialog");

    await dialog
        .getByRole("textbox", { name: "Polygon name: Polygon 1", exact: true })
        .fill("Shared target");
    await dialog
        .getByRole("button", { name: "Rename Polygon 1", exact: true })
        .click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();

    await expect(dialog).toHaveCount(0);

    // Clearing the active selection must retain the named polygon library.
    await clickRibbon(page, "Clear Region");

    await expect(first.locator(".closed-polygon")).toHaveCount(0);
    await expect(second.locator(".closed-polygon")).toHaveCount(0);

    await clickRibbon(page, "Polygons");
    await dialog
        .getByRole("button", { name: "Select Shared target", exact: true })
        .click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(second.locator(".closed-polygon")).toBeVisible();

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        second.getByRole("region", { name: "Image statistics", exact: true })
    ).toContainText("Shared target");
    await expect(
        stats.getByRole("row").filter({ hasText: "second.preview" })
    ).toContainText("255");

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Polygons");
    await dialog
        .getByRole("button", { name: "Delete Shared target", exact: true })
        .click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(second.locator(".closed-polygon")).toHaveCount(0);

    await second
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Polygons");

    await expect(dialog).toContainText("No saved polygons");
});
