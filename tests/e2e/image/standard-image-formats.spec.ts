import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import path from "node:path";

for (const [extension, format] of [
    ["webp", "WebP"],
    ["gif", "GIF"],
    ["bmp", "BMP"],
    ["avif", "AVIF"],
    ["ico", "ICO"]
]) {
    test(`${format} supports ordinary image tools, full-resolution transforms, PNG export and restoration`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        const workspace = await createWorkspace(application, page, profile);
        const name = `color-pattern.${extension}`;
        const file = path.resolve("examples/data/raster", name);

        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("img", { name, exact: true });

        await expect(image).toBeVisible();

        const dimensions = extension === "ico" ? [64, 64] : [256, 192];

        await expect
            .poll(() =>
                image.evaluate((img: HTMLImageElement) => [
                    img.naturalWidth,
                    img.naturalHeight
                ])
            )
            .toEqual(dimensions);
        await clickRibbon(page, "Metadata");

        const metadata = page.getByRole("complementary", {
            name: "Image metadata"
        });

        await expect(metadata).toContainText(format!);

        await clickRibbon(page, "Metadata");
        await page.getByRole("tab", { name: "Image", exact: true }).click();

        await expect(
            page.getByRole("button", { name: "Axes", exact: true })
        ).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Adjust", exact: true })
        ).toBeEnabled();

        await clickRibbon(page, "Eyedropper");
        await page.locator(".slice-viewport").hover();

        await expect(page.locator(".eyedropper-color")).toContainText("RGBA");

        await clickRibbon(page, "Rotate Right");
        await expect
            .poll(() =>
                image.evaluate((img: HTMLImageElement) => [
                    img.naturalWidth,
                    img.naturalHeight
                ])
            )
            .toEqual([dimensions[1], dimensions[0]]);

        await expect(page.getByRole("article")).toHaveCount(1);

        const output = path.join(profile, "export.png");

        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect
            .poll(() =>
                application.evaluate(
                    ({ nativeImage }, filePath) =>
                        nativeImage.createFromPath(filePath).getSize(),
                    output
                )
            )
            .toEqual({ width: dimensions[1], height: dimensions[0] });
        // Reopen from disk to verify persistence beyond the current widget state.
        await clickRibbon(page, "Close");
        await chooseFile(application, workspace);
        await clickRibbon(page, "Open");

        await expect(image).toBeVisible();

        await expect
            .poll(() =>
                image.evaluate((img: HTMLImageElement) => [
                    img.naturalWidth,
                    img.naturalHeight
                ])
            )
            .toEqual([dimensions[1], dimensions[0]]);
    });
}

test("animated GIF imports as a stable still frame without leaving a decoder window open", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);
    await chooseFile(
        application,
        path.resolve("examples/data/raster/color-pattern-animated.gif")
    );
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("img", {
        name: "color-pattern-animated.gif",
        exact: true
    });

    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", /^data:image\/png;base64,/);

    const source = await image.getAttribute("src");

    await page.waitForTimeout(500);

    await expect(image).toHaveAttribute("src", source!);
    expect(
        await application.evaluate(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows().length
        )
    ).toBe(1);
});
