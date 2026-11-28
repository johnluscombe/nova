import { readFile, readdir, writeFile } from "node:fs/promises";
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

for (const version of [1, 2]) {
    test(`TerraSAR-X SSC COSAR v${version} layers restore and export`, async ({
        application,
        profile
    }) => {
        const directory = path.resolve(
            `examples/data/terrasar/cosar-v${version}`
        );
        const name = (await readdir(directory)).find(file =>
            file.endsWith(".xml")
        )!;
        let source = path.join(directory, name);

        if (version === 1) {
            source = path.join(profile, "ssc.zip");

            const entries: Record<string, Uint8Array> = {
                [name]: await readFile(path.join(directory, name))
            };

            for (const file of await readdir(
                path.join(directory, "IMAGEDATA")
            )) {
                entries[`IMAGEDATA/${file}`] = await readFile(
                    path.join(directory, "IMAGEDATA", file)
                );
            }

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

        await expect(image).toContainText("TerraSAR-X SSC");
        await expect(image).toContainText(
            version === 1 ? "Signed int16 I/Q" : "IEEE float16 I/Q"
        );

        const selector = image.getByRole("combobox", {
            name: "TerraSAR-X measurement"
        });

        await selector.click();
        await page.getByRole("option", { name: "HV (2)", exact: true }).click();

        await expect(selector).toHaveValue("HV (2)");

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

        await expect(selector).toHaveValue("HV (2)");
        await expect(image).toContainText("Imaginary component");

        const output = path.join(profile, "ssc.png");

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

test("standalone COSAR exposes stored values and excludes invalid pixels", async ({
    application,
    profile
}) => {
    const source = path.resolve(
        "examples/data/terrasar/cosar-v1/IMAGEDATA/image_HH.cos"
    );
    const page = await application.firstWindow();

    await createScenario(application, page, profile);
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("article", {
        name: "image_HH.cos",
        exact: true
    });

    await expect(
        image.getByRole("img", { name: "image_HH.cos", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Metadata");

    await expect(image).toContainText("TerraSAR-X COSAR (unannotated)");

    const values = await page.evaluate(
        async source => ({
            valid: await window.images!.pixel(
                source,
                "nova.terrasar",
                2,
                3,
                "real",
                1
            ),
            invalid: await window.images!.pixel(
                source,
                "nova.terrasar",
                0,
                0,
                "real",
                1
            )
        }),
        source
    );

    expect(values.valid.value).toBe(204);
    expect(values.invalid.value).toBeNull();
});

for (const kind of ["MGD", "GEC", "EEC"]) {
    test(`TerraSAR-X ${kind} package opens with detected layers`, async ({
        application,
        profile
    }) => {
        const directory = path.resolve(
            `examples/data/terrasar/${kind.toLowerCase()}`
        );
        const name = (await readdir(directory)).find(file =>
            file.endsWith(".xml")
        )!;
        const source = path.join(profile, `${kind}.zip`);
        const entries: Record<string, Uint8Array> = {
            [name]: await readFile(path.join(directory, name))
        };

        for (const file of await readdir(path.join(directory, "IMAGEDATA"))) {
            entries[`IMAGEDATA/${file}`] = await readFile(
                path.join(directory, "IMAGEDATA", file)
            );
        }

        await writeFile(source, zipSync(entries));

        const page = await application.firstWindow();

        await createScenario(application, page, profile);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("article", { name, exact: true });

        await expect(
            image.getByRole("img", { name, exact: true })
        ).toBeVisible();
        await expect(page.getByRole("article")).toHaveCount(1);

        await clickRibbon(page, "Metadata");

        await expect(image).toContainText(`TerraSAR-X ${kind}`);

        const selector = image.getByRole("combobox", {
            name: "TerraSAR-X measurement"
        });

        await selector.click();
        await page.getByRole("option", { name: "HV (2)", exact: true }).click();

        await expect(selector).toHaveValue("HV (2)");
        await expect(image).toContainText("Detected amplitude DN");

        await clickRibbon(page, "Statistics");

        await expect(
            image.getByRole("region", { name: "Image statistics" })
        ).toBeVisible();
    });
}
