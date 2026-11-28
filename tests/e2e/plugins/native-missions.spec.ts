import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";
import { test, expect } from "../support/fixtures";
import {
    chooseFile,
    clickRibbon,
    createScenario,
    selectRibbonFor
} from "../support/helpers";

for (const mission of ["RS2", "RCM", "CSK", "CSG"]) {
    test(`${mission} native complex products select, restore and export`, async ({
        application,
        profile
    }) => {
        const radar = mission === "RS2" || mission === "RCM";
        const name = radar
            ? "product.xml"
            : `synthetic-${mission.toLowerCase()}-scs.h5`;
        let source = path.resolve(`examples/data/cosmo-skymed/${name}`);

        if (radar) {
            const folder = path.resolve(
                `examples/data/radarsat/${mission.toLowerCase()}`
            );
            const files =
                mission === "RCM"
                    ? [
                          "metadata/product.xml",
                          "imagery/image_HH.tif",
                          "imagery/image_HV.tif"
                      ]
                    : ["product.xml", "image_HH.tif", "image_HV.tif"];
            const entries: Record<string, Uint8Array> = {};

            for (const file of files) {
                entries[file] = await readFile(path.join(folder, file));
            }

            source = path.join(profile, `${mission}.zip`);
            await writeFile(source, zipSync(entries));
        }

        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);

        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("article", { name, exact: true });
        const preview = image.getByRole("img", { name, exact: true });

        await expect(preview).toBeVisible();
        await expect(page.getByRole("article")).toHaveCount(1);

        await clickRibbon(page, "Metadata");

        await expect(image).toContainText(
            mission === "RS2"
                ? "RADARSAT-2 SLC"
                : mission === "RCM"
                  ? "RCM SLC"
                  : "COSMO-SkyMed"
        );

        const selector = image.getByRole("combobox", {
            name: radar ? "RADARSAT measurement" : "COSMO-SkyMed measurement"
        });
        const label = radar ? "HV (2)" : "S02 / HV (2)";

        await selector.click();
        await page.getByRole("option", { name: label, exact: true }).click();

        await expect(selector).toHaveValue(label);

        await clickRibbon(page, "Scaling");
        await page
            .getByRole("menuitemradio", { name: "Imaginary", exact: true })
            .click();

        await expect(image).toContainText("Imaginary component");

        await clickRibbon(page, "Statistics");

        await expect(
            image.getByRole("region", { name: "Image statistics" })
        ).toBeVisible();

        for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
            if (action !== "Crop") {
                await selectRibbonFor(page, "Metadata");

                await expect(
                    page.getByRole("button", { name: action, exact: true })
                ).toHaveCount(0);

                continue;
            }

            await selectRibbonFor(page, action);

            await expect(
                page.getByRole("button", { name: action, exact: true })
            ).toBeDisabled();
        }

        // Reopen from disk to verify persistence beyond the current widget state.
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");

        await expect(preview).toBeVisible();

        await clickRibbon(page, "Metadata");

        await expect(selector).toHaveValue(label);
        await expect(image).toContainText("Imaginary component");

        const output = path.join(profile, `${mission}.png`);

        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");

        await expect.poll(() => existsSync(output)).toBe(true);
        expect((await readFile(output)).subarray(0, 8)).toEqual(
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        );
    });
}
