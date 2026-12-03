import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { chooseFile, clickRibbon, createWorkspace } from "../support/helpers";

// JPEG 2000 belongs to the built-in Raster plugin, without optional readers.
test.use({
    ngaReader: false,
    nasaReader: false,
    nisarReader: false,
    capellaReader: false
});

for (const name of ["rgb.jp2", "georeferenced-uint16.jp2", "raw.j2k"]) {
    test(`JPEG 2000 ${name} opens, preserves native data, and restores its view`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        const workspace = await createWorkspace(application, page, profile);
        const source = path.resolve("examples/data/jpeg2000", name);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");
        const widget = page.getByRole("article", { name, exact: true });
        const preview = widget.getByRole("img", { name, exact: true });
        await expect(preview).toBeVisible({ timeout: 30000 });
        await clickRibbon(page, "Metadata");
        await expect(widget).toContainText("JPEG 2000");
        await expect(widget).toContainText("JP2OpenJPEG");

        // Native Save retains the original encoding and samples byte for byte.
        const saved = path.join(
            profile,
            name === "raw.j2k" ? "copy.jpc" : `copy-${name}`
        );
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, saved);
        await clickRibbon(page, "Export");
        await expect.poll(() => existsSync(saved)).toBe(true);
        expect(await readFile(saved)).toEqual(await readFile(source));

        if (name === "rgb.jp2") {
            const output = path.join(profile, "rgb-export.png");
            await application.evaluate(({ dialog }, filePath) => {
                dialog.showSaveDialog = async () => ({
                    canceled: false,
                    filePath
                });
            }, output);
            await clickRibbon(page, "Export");
            await expect.poll(() => existsSync(output)).toBe(true);
            const pixel = await application.evaluate(
                ({ nativeImage }, filePath) => [
                    ...nativeImage
                        .createFromPath(filePath)
                        .toBitmap()
                        .subarray((2 * 32 + 3) * 4, (2 * 32 + 3) * 4 + 4)
                ],
                output
            );
            expect(pixel).toEqual([20, 18, 21, 255]);
            const selector = widget.getByRole("combobox", {
                name: "JPEG 2000 view"
            });

            await selector.click();
            await page
                .getByRole("option", { name: "Band 2", exact: true })
                .click();
            expect(
                (
                    await page.evaluate(
                        source =>
                            window.images!.pixel(
                                source,
                                "nova.raster",
                                2,
                                3,
                                undefined,
                                3
                            ),
                        source
                    )
                ).value
            ).toBe(18);
        } else {
            expect(
                (
                    await page.evaluate(
                        source =>
                            window.images!.pixel(source, "nova.raster", 2, 3),
                        source
                    )
                ).value
            ).toBe(1203);
            if (name.startsWith("georeferenced")) {
                await clickRibbon(page, "Axes");
                await expect(
                    widget.getByRole("img", {
                        name: "X axis: Easting (m)",
                        exact: true
                    })
                ).toBeVisible();
            }
        }

        await clickRibbon(page, "New");
        await chooseFile(application, workspace);
        await clickRibbon(page, "Open");
        await expect(preview).toBeVisible();
        if (name === "rgb.jp2") {
            await clickRibbon(page, "Metadata");
            await expect(
                widget.getByRole("combobox", { name: "JPEG 2000 view" })
            ).toHaveValue("Band 2");
        }
        await expect(page.getByRole("alert")).toHaveCount(0);
    });
}
