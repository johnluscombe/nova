import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createScenario, chooseFile, clickRibbon } from "../support/helpers";

for (const [sample, expected] of [
    ["cphd/synthetic-irregular.cphd", "<PVP>"],
    ["sidd/synthetic-multiple-images.nitf", "Data extensions"],
    ["raster/color-pattern.png", '"EXIF"'],
    ["vector/pattern.svg", "<svg"]
]) {
    test(`raw metadata exposes embedded source content for ${sample}`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        await createScenario(application, page, profile);
        await chooseFile(application, path.resolve("examples/data", sample!));
        await clickRibbon(page, "Add Image");
        const widget = page.getByRole("article", {
            name: path.basename(sample!),
            exact: true
        });
        await expect(widget.getByRole("img").first()).toBeVisible({
            timeout: 30000
        });
        await clickRibbon(page, "Metadata");

        // Metadata is fetched only when requested; the summary remains available.
        await expect(
            widget.getByRole("complementary", {
                name: "Image metadata",
                exact: true
            })
        ).toBeVisible();
        await widget.getByText("Raw source metadata", { exact: true }).click();
        await expect(
            widget.getByRole("button", {
                name: "Raw source metadata",
                exact: true
            })
        ).toHaveAttribute("aria-expanded", "true");
        const dialog = page.getByRole("dialog", {
            name: "Raw source metadata",
            exact: true
        });
        await expect(dialog).toBeVisible();
        const raw = dialog
            .getByLabel("Raw metadata document", { exact: true })
            .first();
        await expect(raw).toContainText(expected!, { timeout: 30000 });
        await expect(raw).toHaveCSS("font-family", /monospace/);
        await expect(dialog.locator(".nova-dialog-body")).toHaveCSS(
            "overflow",
            "auto"
        );
        await expect
            .poll(async () => (await dialog.boundingBox())!.width)
            .toBeGreaterThan(600);
        if (sample!.startsWith("cphd")) {
            await expect(raw).toContainText("\n  <");
        }
        if (sample!.startsWith("sidd")) {
            expect(await dialog.locator("pre").count()).toBeGreaterThan(1);
        }
        await dialog
            .getByRole("button", { name: "Close", exact: true })
            .click();
        await expect(dialog).not.toBeVisible();
    });
}
