import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";
import { test, expect } from "../support/fixtures";
import { chooseFile, clickRibbon, createScenario } from "../support/helpers";

for (const kind of ["GEC", "GEO"]) {
    test(`Capella ${kind} metadata, coordinates and scenario restore`, async ({
        application,
        profile
    }) => {
        const name = `synthetic-capella-${kind.toLowerCase()}.tif`;
        const source = path.resolve(
            "node_modules/@nova/capella-reader/examples/data/capella",
            name
        );
        let input = source;

        if (kind === "GEC") {
            input = path.join(profile, "capella.zip");

            const entries: Record<string, Uint8Array> = {};

            for (const file of [
                name,
                name.replace(".tif", ".json"),
                name.replace(".tif", "_extended.json")
            ]) {
                entries[file] = await readFile(
                    path.join(path.dirname(source), file)
                );
            }

            await writeFile(input, zipSync(entries));
        }

        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);

        await chooseFile(application, input);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("article", { name, exact: true });
        const preview = image.getByRole("img", { name, exact: true });

        await expect(preview).toBeVisible();
        await expect(page.getByRole("article")).toHaveCount(1);

        await clickRibbon(page, "Metadata");

        await expect(image).toContainText(`Capella ${kind}`);
        await expect(image).toContainText("sigma_nought");
        await expect(image).toContainText("0.125");

        await clickRibbon(page, "Axes");

        await expect(
            image.getByRole("img", { name: "X axis: Easting (m)", exact: true })
        ).toBeVisible();

        await clickRibbon(page, "Statistics");

        await expect(
            image.getByRole("region", { name: "Image statistics" })
        ).toBeVisible();

        // Reopen from disk to verify persistence beyond the current widget state.
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");

        await expect(preview).toBeVisible();

        await clickRibbon(page, "Metadata");

        await expect(image).toContainText(`Capella ${kind}`);

        const output = path.join(profile, "detected.png");

        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");

        await expect.poll(() => existsSync(output)).toBe(true);
    });
}
