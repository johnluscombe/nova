import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createScenario, chooseFile, clickRibbon } from "../support/helpers";

// Fixed source coordinates distinguish decoded samples from display intensities.
const cases: [string, string, number][] = [
    ...["1.0.0", "1.0.1", "1.1.0", "1.2.0", "1.2.1", "1.3.0"].map(
        version =>
            ["sicd", `synthetic-v${version}.sicd`, 17] as [
                string,
                string,
                number
            ]
    ),
    ["sicd", "synthetic-int16.sicd", 17],
    ["sicd", "synthetic-segmented.sicd", 17],
    ["sicd", "synthetic-amplitude-phase.sicd", -9 / 16 / Math.sqrt(2)],
    ...[1, 2, 3].flatMap(
        version =>
            [
                ["sidd", `synthetic-v${version}-mono8.sidd`, 67],
                ["sidd", `synthetic-v${version}-mono16.sidd`, 20100],
                [
                    "sidd",
                    `synthetic-v${version}-rgb.sidd`,
                    67 * 0.2126 + 33 * 0.7152 + 188 * 0.0722
                ]
            ] as [string, string, number][]
    ),
    ["sidd", "synthetic-segmented.sidd", 20100],
    ["sidd", "synthetic-associated-sicd.nitf", 67],
    ["sidd", "synthetic-multiple-images.nitf", 67],
    ...["cf8", "ci4", "ci2"].flatMap(
        encoding =>
            [
                ["cphd", `synthetic-scaled-${encoding}.cphd`, 34],
                ["crsd", `synthetic-sar-${encoding}.crsd`, 34],
                ["crsd", `synthetic-rcv-${encoding}.crsd`, 34]
            ] as [string, string, number][]
    ),
    ["cphd", "synthetic-irregular.cphd", 17]
];

for (const [family, name, expected] of cases) {
    test(`${family} variation ${name} opens and retains decoded source values`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        await createScenario(application, page, profile);
        const source = path.resolve("examples/data", family, name);

        // Import through discovery, including ambiguous NITF files containing both XML types.
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");
        const widget = page.getByRole("article", { name, exact: true });
        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible({ timeout: 30000 });
        await expect(widget).toContainText("32 × 24");

        const pixel = await page.evaluate(
            ({ source, family }) =>
                window.images!.pixel(
                    source,
                    `nova.${family}`,
                    2,
                    3,
                    family === "sidd" ? undefined : "real"
                ),
            { source, family }
        );
        expect(pixel.value).toBeCloseTo(expected, 3);

        // The multi-image product intentionally displays its first derived image.
        if (name === "synthetic-multiple-images.nitf") {
            await clickRibbon(page, "Metadata");
            await expect(
                widget.getByRole("complementary", {
                    name: "Image metadata",
                    exact: true
                })
            ).toContainText("First of 2");
        }
    });
}
