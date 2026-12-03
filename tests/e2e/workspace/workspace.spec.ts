import {
    clickRibbon,
    selectRibbonFor,
    createWorkspace,
    chooseFile
} from "../support/helpers";
import { test, expect } from "../support/fixtures";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test("creates a workspace, opens a raster widget, and shows metadata", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const ribbon = page.getByRole("region", { name: "Workspace ribbon" });

    // The ribbon is a labelled section and native dialogs are stubbed in main.
    await expect(page.getByRole("tab", { name: /^Image$/ })).toHaveCount(0);
    await expect(
        ribbon.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();

    const workspacePath = path.join(profile, "test.nova");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, workspacePath);
    await clickRibbon(page, "New");
    await clickRibbon(page, "Save");

    await expect(
        ribbon.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();

    // Build the raster locally so the basic workspace test has no external image dependency.
    const imagePath = path.join(profile, "sample.png");
    const png = await application.evaluate(({ nativeImage }) => {
        const pixels = Buffer.alloc(16, 0);

        pixels.fill(255, 12); // One white pixel; three transparent pixels.

        return nativeImage
            .createFromBitmap(pixels, { width: 2, height: 2 })
            .toPNG()
            .toString("base64");
    });

    await writeFile(imagePath, Buffer.from(png, "base64"));
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [filePath]
        });
    }, imagePath);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "sample.png",
        exact: true
    });

    await expect(widget.getByRole("img", { name: "sample.png" })).toBeVisible();

    await selectRibbonFor(page, "Metadata");

    await expect(
        page.getByRole("tab", { name: "Analysis", exact: true })
    ).toHaveCount(0);

    for (const name of [
        "Statistics",
        "Axes",
        "Slice",
        "Polygon",
        "Attach Metadata",
        "Color Scale"
    ]) {
        await expect(
            ribbon.getByRole("button", { name, exact: true })
        ).toHaveCount(0);
    }

    await expect(
        ribbon.getByRole("button", { name: "Eyedropper", exact: true })
    ).toBeEnabled();

    await clickRibbon(page, "Metadata");

    await expect(
        widget.getByRole("complementary", { name: "Image metadata" })
    ).toBeVisible();
    await expect(widget.getByText(imagePath, { exact: true })).toBeVisible();
});

test("JPEG editor tools remain available after workspace restore", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const imagePath = path.join(profile, "gray.jpg");
    const jpeg = await application.evaluate(({ nativeImage }) => {
        const pixels = Buffer.alloc(8 * 8 * 4, 128);

        for (let i = 3; i < pixels.length; i += 4) {
            pixels[i] = 255;
        }

        return nativeImage
            .createFromBitmap(pixels, { width: 8, height: 8 })
            .toJPEG(100)
            .toString("base64");
    });

    await writeFile(imagePath, Buffer.from(jpeg, "base64"));
    await chooseFile(application, imagePath);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", { name: "gray.jpg", exact: true });

    await expect(
        widget.getByRole("img", { name: "gray.jpg", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Eyedropper");

    await expect(
        page.getByRole("button", { name: "Eyedropper", exact: true })
    ).toHaveAttribute("aria-pressed", "true");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "New");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        widget.getByRole("img", { name: "gray.jpg", exact: true })
    ).toBeVisible();

    await selectRibbonFor(page, "Eyedropper");

    await expect(
        page.getByRole("button", { name: "Eyedropper", exact: true })
    ).toBeEnabled();
    await expect(
        page.getByRole("button", { name: "Statistics", exact: true })
    ).toHaveCount(0);
});
