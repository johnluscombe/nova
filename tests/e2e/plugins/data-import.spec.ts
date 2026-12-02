import path from "node:path";
import { readdir, readFile, rm } from "node:fs/promises";
import { test, expect } from "../support/fixtures";
import { chooseFile, clickRibbon, createScenario } from "../support/helpers";

// The importer is a base Nova feature, independent of proprietary product readers.
test.use({
    ngaReader: false,
    nasaReader: false,
    nisarReader: false,
    capellaReader: false
});

for (const name of [
    "matrix.npy",
    "arrays.npz",
    "classic.mat",
    "v4.mat",
    "v73.mat",
    "datasets.h5",
    "complex-cube.npy",
    "matrix.csv",
    "complex.csv",
    "columns.csv",
    "big-endian.bin"
]) {
    test(`Data Import opens ${name} with exact values and durable scenario settings`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        const source = path.resolve("examples/data/numeric", name);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");
        const dialog = page.getByRole("dialog", {
            name: "Data Import",
            exact: true
        });
        await expect(dialog).toBeVisible();
        if (name === "complex.csv") {
            await dialog
                .getByRole("combobox", { name: "CSV sample type", exact: true })
                .click();
            await page
                .getByRole("option", { name: "complex128", exact: true })
                .click();
            await dialog
                .getByRole("button", { name: "Read CSV settings", exact: true })
                .click();
        }
        await expect(
            dialog.getByRole("button", { name: "Preview", exact: true })
        ).toBeEnabled({ timeout: 30000 });

        let band: number | undefined;
        let row = 2;
        let column = 3;
        let expected = 15;
        if (name === "big-endian.bin") {
            await dialog.getByLabel("Rows", { exact: true }).fill("4");
            await dialog.getByLabel("Columns", { exact: true }).fill("6");
            await dialog
                .getByRole("combobox", { name: "Sample type", exact: true })
                .click();
            await page
                .getByRole("option", { name: "int16", exact: true })
                .click();
            await dialog
                .getByRole("combobox", { name: "Byte order", exact: true })
                .click();
            await page
                .getByRole("option", { name: "big", exact: true })
                .click();
            await dialog
                .getByLabel("Header offset (bytes)", { exact: true })
                .fill("16");
        }
        if (name.endsWith(".mat") || name === "datasets.h5") {
            await dialog
                .getByRole("combobox", {
                    name: "Array or dataset",
                    exact: true
                })
                .click();
            const variable =
                name === "datasets.h5"
                    ? /^\/science\/cube /
                    : name === "v73.mat"
                      ? /^\/matrix /
                      : /^matrix /;
            await page.getByRole("option", { name: variable }).click();
        }
        if (name === "datasets.h5" || name === "complex-cube.npy") {
            await dialog.getByLabel(/Dimension 0 index/).fill("1");
            expected = 115;
            band = 2;
        }
        if (name === "columns.csv") {
            await dialog
                .getByRole("combobox", { name: "CSV layout", exact: true })
                .click();
            await page
                .getByRole("option", { name: "Value column", exact: true })
                .click();
            await dialog
                .getByRole("combobox", { name: "Value column", exact: true })
                .click();
            await page
                .getByRole("option", { name: "1: value", exact: true })
                .click();
            await expect(
                page.getByRole("option", { name: "1: value", exact: true })
            ).toHaveCount(0);
            await dialog
                .getByRole("combobox", {
                    name: "Coordinate column",
                    exact: true
                })
                .click();
            await page
                .getByRole("option", { name: "0: time", exact: true })
                .click();
            await dialog
                .getByRole("button", { name: "Read CSV settings", exact: true })
                .click();
            row = 0;
            column = 2;
            expected = 13;
        }
        await dialog
            .getByRole("button", { name: "Preview", exact: true })
            .click();
        await expect(
            dialog.getByRole("img", {
                name: "Data import preview",
                exact: true
            })
        ).toBeVisible({ timeout: 30000 });
        if (name === "matrix.npy") {
            await dialog.screenshot({
                path: test.info().outputPath("data-import-preview.png")
            });
        }
        await dialog
            .getByRole("button", { name: "Open Data", exact: true })
            .click();
        await expect(dialog).toHaveCount(0);
        const widget = page.getByRole("article", { name, exact: true });
        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible({ timeout: 30000 });

        const cache = path.join(
            await application.evaluate(({ app }) => app.getPath("userData")),
            "imports/data"
        );
        const descriptor = path.join(
            cache,
            (await readdir(cache)).find(file => file.endsWith(".novaarray"))!
        );
        const value = await page.evaluate(
            async ({ descriptor, row, column, band, complex }) =>
                window.images!.pixel(
                    descriptor,
                    "nova.raster",
                    row,
                    column,
                    complex ? "real" : undefined,
                    band
                ),
            {
                descriptor,
                row,
                column,
                band,
                complex: name === "complex-cube.npy" || name === "complex.csv"
            }
        );
        expect(value.value).toBe(expected);
        expect(JSON.parse(await readFile(descriptor, "utf8")).source).toBe(
            source
        );
        if (name === "matrix.npy") {
            const output = path.join(profile, "import-export.png");
            await application.evaluate(({ dialog }, filePath) => {
                dialog.showSaveDialog = async () => ({
                    canceled: false,
                    filePath
                });
            }, output);
            await clickRibbon(page, "Save");
            await expect
                .poll(async () =>
                    readFile(output)
                        .then(() => true)
                        .catch(() => false)
                )
                .toBe(true);
        }
        await clickRibbon(page, "Metadata");
        await expect(widget).toContainText(source);

        // The scenario embeds settings; deleting the disposable descriptor is recoverable.
        await clickRibbon(page, "Close");
        await rm(cache, { recursive: true, force: true });
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible({ timeout: 30000 });
        await expect(
            page.getByRole("dialog", { name: "Data Import", exact: true })
        ).toHaveCount(0);
        await expect(page.getByRole("alert")).toHaveCount(0);
    });
}

test("cancelling Data Import leaves the workspace available for another file", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await createScenario(application, page, profile);
    await chooseFile(
        application,
        path.resolve("examples/data/numeric/matrix.npy")
    );
    await clickRibbon(page, "Add Image");
    const dialog = page.getByRole("dialog", {
        name: "Data Import",
        exact: true
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();
});
