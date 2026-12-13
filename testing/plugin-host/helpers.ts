import path from "node:path";
import { expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

/**
 * Stub the save dialog and create an isolated workspace for the desktop
 * test.
 *
 * @param application - Electron application under test.
 * @param page - Playwright page displaying the application under test.
 * @param profile - Profile used by create workspace.
 * @returns Stub the save dialog and create an isolated workspace for the
 * desktop test.
 */
export async function createWorkspace(
    application: ElectronApplication,
    page: Page,
    profile: string
) {
    const file = path.join(profile, "test.nova");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
        page.getByText("test.nova - Nova Imagery", { exact: true })
    ).toBeVisible();

    return file;
}

/**
 * Stub the next native open-dialog result with the supplied test file.
 *
 * @param application - Electron application under test.
 * @param file - Local file or path used by this operation.
 */
export async function chooseFile(
    application: ElectronApplication,
    file: string
) {
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [filePath]
        });
    }, file);
}

/**
 * Select the tab that owns a built-in ribbon control.
 *
 * @param page - Playwright page displaying the application under test.
 * @param label - Human-readable label displayed without interpreting it as
 * markup.
 */
export async function selectRibbonFor(page: Page, label: string) {
    const analysisTools = [
        "Statistics",
        "Histogram",
        "Slice",
        "Measure",
        "Polygon",
        "Polygons",
        "Clear Region"
    ].includes(label);
    const imageTools = [
        "Zoom In",
        "Zoom Out",
        "Fit",
        "Undo",
        "Redo",
        "Draw",
        "Resize",
        "Erase",
        "Adjust",
        "Rotate",
        "Flip",
        "Eyedropper",
        "Rotate Left",
        "Rotate Right",
        "Flip Horizontal",
        "Flip Vertical",
        "Attach Metadata",
        "Export Data",
        "Metadata",
        "Axes",
        "Pixel Values",
        "Statistics",
        "Histogram",
        "Scaling",
        "Color Scale",
        "Slice",
        "Measure",
        "Polygon",
        "Polygons",
        "Crop",
        "Clear Region"
    ].includes(label);

    await page
        .getByRole("tab", {
            name: analysisTools ? "Analysis" : imageTools ? "Image" : "Home",
            exact: true
        })
        .click();
}

/**
 * Select the owning ribbon tab before clicking the named control.
 *
 * @param page - Playwright page displaying the application under test.
 * @param label - Human-readable label displayed without interpreting it as
 * markup.
 */
export async function clickRibbon(page: Page, label: string) {
    await selectRibbonFor(page, label);
    if (
        [
            "Rotate Left",
            "Rotate Right",
            "Flip Horizontal",
            "Flip Vertical"
        ].includes(label)
    ) {
        await page
            .getByRole("button", {
                name: label.startsWith("Rotate") ? "Rotate" : "Flip",
                exact: true
            })
            .click();
        await page.getByRole("menuitem", { name: label, exact: true }).click();
    } else {
        await page.getByRole("button", { name: label, exact: true }).click();
    }
}
