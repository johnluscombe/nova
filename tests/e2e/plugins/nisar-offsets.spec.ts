import path from "node:path";
import { test, expect } from "../support/fixtures";
import { chooseFile, clickRibbon, createScenario } from "../support/helpers";

for (const kind of ["ROFF", "GOFF"]) {
    test(`NISAR ${kind} offset layers and grids restore`, async ({
        application,
        profile
    }) => {
        const source = path.resolve(
            `node_modules/@nova/nisar-reader/examples/data/nisar/nisar-demo-${kind.toLowerCase()}.h5`
        );
        const name = path.basename(source);
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);

        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("article", { name, exact: true });
        const preview = image.getByRole("img", { name, exact: true });

        await expect(preview).toBeVisible();

        await clickRibbon(page, "Metadata");

        await expect(image).toContainText(`NISAR ${kind}`);
        await expect(image).toContainText("Along-track offset (meters)");

        const selector = image.getByRole("combobox", { name: "NISAR layer" });
        const label =
            "LSAR / A / HH / pixelOffsets / layer2 / slantRangeOffset (9)";

        await selector.click();
        await page.getByRole("option", { name: label, exact: true }).click();

        await expect(selector).toHaveValue(label);
        await expect(image).toContainText("Slant-range offset (meters)");

        const pixel = await page.evaluate(
            source =>
                window.images!.pixel(
                    source,
                    "nova.nisar-reader",
                    2,
                    3,
                    undefined,
                    9
                ),
            source
        );

        expect(pixel.value).toBeCloseTo(9.75);

        await clickRibbon(page, "Axes");

        await expect(
            image.getByRole("img", {
                name:
                    kind === "GOFF"
                        ? "X axis: Easting (m)"
                        : "X axis: Slant range (m)",
                exact: true
            })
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

        await expect(selector).toHaveValue(label);
    });
}
