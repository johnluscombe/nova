import type { ElectronApplication, Page } from "@playwright/test";
import { expect } from "./fixtures";
import path from "node:path";

/**
 * Stub the save dialog and create an isolated scenario for the desktop
 * test.
 */
export async function createScenario(
    application: ElectronApplication,
    page: Page,
    profile: string
) {
    const file = path.join(profile, "test.scenario");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();

    return file;
}

/**
 * Stub the next native open-dialog result with the supplied test file.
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

/** Select the tab that owns a built-in ribbon control. */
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
            name:
                label === "Form SICD"
                    ? "CPHD"
                    : label === "Create SIDD"
                      ? "SICD"
                      : analysisTools
                        ? "Analysis"
                        : imageTools
                          ? "Image"
                          : "Home",
            exact: true
        })
        .click();
}

/**
 * Select the owning ribbon tab before clicking the named control.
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
