import { test, expect } from "../support/fixtures";
import { previewPluginFiles } from "../support/preview-plugin";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({ pluginFiles: previewPluginFiles({ "50th percentile": 127.5 }) });

test("named polygons survive workspace reopening and support selection, rename and deletion", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const file = path.join(profile, "targets.preview");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/><rect width="4" height="8" fill="black"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "targets.preview",
        exact: true
    });

    await expect(
        widget.getByRole("img", { name: "targets.preview", exact: true })
    ).toBeVisible();

    const pane = widget.getByRole("region", {
        name: "Image statistics",
        exact: true
    });
    const median = pane
        .getByText("50th percentile", { exact: true })
        .locator("..")
        .locator("dd");

    for (const [index, name, left, right, value] of [
        [1, "Dark target", 0.1, 3.9, "0"],
        [2, "Bright reference", 4.1, 7.9, "255"]
    ] as const) {
        await clickRibbon(page, "Polygon");

        const viewport = widget.locator(".slice-viewport");
        const bounds = (await viewport.boundingBox())!;
        const scale = Math.min(bounds.width / 8, bounds.height / 8);
        const x = bounds.x + (bounds.width - 8 * scale) / 2;
        const y = bounds.y + (bounds.height - 8 * scale) / 2;

        for (const [column, row] of [
            [left, 0.1],
            [right, 0.1],
            [right, 7.9],
            [left, 7.9]
        ]) {
            await page.mouse.click(x + column! * scale, y + row! * scale);
        }

        await viewport.press("Enter");

        await expect(median).toHaveText(value);

        await clickRibbon(page, "Polygons");

        const dialog = page.getByRole("dialog");

        await dialog
            .getByRole("textbox", {
                name: `Polygon name: Polygon ${index}`,
                exact: true
            })
            .fill(name);
        await dialog
            .getByRole("button", {
                name: `Rename Polygon ${index}`,
                exact: true
            })
            .click();

        await expect(
            dialog.getByRole("button", { name: `Select ${name}`, exact: true })
        ).toHaveAttribute("aria-pressed", "true");

        await dialog.getByRole("button", { name: "Done", exact: true }).click();

        await expect(dialog).toHaveCount(0);
        await expect(pane).toContainText(name);
    }

    await clickRibbon(page, "Clear Region");

    await expect(median).toHaveText("127.5");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        widget.getByRole("img", { name: "targets.preview", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Polygons");

    const dialog = page.getByRole("dialog");

    await expect(
        dialog.getByRole("button", {
            name: "Select Bright reference",
            exact: true
        })
    ).toBeVisible();

    await dialog
        .getByRole("button", { name: "Select Dark target", exact: true })
        .click();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(median).toHaveText("0");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(median).toHaveText("0");
    await expect(pane).toContainText("Dark target");

    await clickRibbon(page, "Polygons");
    await dialog
        .getByRole("button", { name: "Delete Dark target", exact: true })
        .click();

    await expect(
        dialog.getByRole("button", { name: "Select Dark target", exact: true })
    ).toHaveCount(0);

    await dialog.getByRole("button", { name: "Done", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(median).toHaveText("127.5");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        widget.getByRole("img", { name: "targets.preview", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Polygons");

    await expect(
        dialog.getByRole("button", { name: "Select Dark target", exact: true })
    ).toHaveCount(0);
    await expect(
        dialog.getByRole("button", {
            name: "Select Bright reference",
            exact: true
        })
    ).toBeVisible();
});
