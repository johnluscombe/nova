import { test, expect } from "../support/fixtures";
import { clickRibbon } from "../support/helpers";

// A format-neutral plugin exercises the public Settings contract without SAR UI in Nova.
const manifest = {
    apiVersion: 1,
    id: "example.preferences",
    name: "Preferences example",
    main: "index.ts",
    extensions: [],
    ribbon: {
        tabs: [
            {
                id: "preferences",
                label: "Preferences example",
                groups: [
                    {
                        id: "probe",
                        label: "Probe",
                        buttons: [{ id: "probe", label: "Probe" }]
                    }
                ]
            }
        ]
    },
    settings: {
        tabs: [
            {
                id: "processing",
                label: "Example processing",
                groups: [
                    {
                        id: "algorithm",
                        label: "Algorithm",
                        fields: [
                            {
                                key: "size",
                                type: "number",
                                label: "Output size",
                                default: 128,
                                min: 64,
                                max: 512,
                                integer: true
                            },
                            {
                                key: "window",
                                type: "select",
                                label: "Weighting",
                                default: "hann",
                                options: [
                                    { label: "Hann", value: "hann" },
                                    { label: "Uniform", value: "uniform" }
                                ]
                            },
                            {
                                key: "enabled",
                                type: "boolean",
                                label: "Keep intermediates",
                                default: false
                            }
                        ]
                    }
                ]
            },
            {
                id: "paths",
                label: "Example paths",
                groups: [
                    {
                        id: "files",
                        label: "Files",
                        fields: [
                            {
                                key: "title",
                                type: "text",
                                label: "Recipe title",
                                default: "Example",
                                required: true
                            },
                            {
                                key: "dem",
                                type: "file",
                                label: "Elevation file",
                                default: ""
                            },
                            {
                                key: "folder",
                                type: "directory",
                                label: "Output folder",
                                default: ""
                            }
                        ]
                    }
                ]
            }
        ]
    }
};

test.use({
    pluginFiles: {
        "preferences/plugin.json": JSON.stringify(manifest),
        "preferences/index.ts":
            "export default { executeRibbonAction(_id, _context, parameters) { return { message: JSON.stringify(parameters) }; } };"
    }
});

test("plugin tabs validate, save, cancel, browse paths and restore per-tab defaults", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    const processing = dialog.getByRole("tab", {
        name: "Example processing",
        exact: true
    });
    const paths = dialog.getByRole("tab", {
        name: "Example paths",
        exact: true
    });
    const size = dialog.getByRole("spinbutton", {
        name: "Output size",
        exact: true
    });
    const save = dialog.getByRole("button", { name: "Save", exact: true });

    await clickRibbon(page, "Settings");
    await processing.click();
    await size.fill("256");
    await dialog
        .getByRole("combobox", { name: "Weighting", exact: true })
        .click();
    await page.getByRole("option", { name: "Uniform", exact: true }).click();
    await dialog
        .getByRole("switch", { name: "Keep intermediates", exact: true })
        .click();
    await paths.click();
    await dialog
        .getByRole("textbox", { name: "Recipe title", exact: true })
        .fill("My recipe");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [filePath]
        });
    }, `${profile}/elevation.tif`);
    await dialog
        .getByRole("button", { name: "Browse Elevation file", exact: true })
        .click();
    await expect(
        dialog.getByRole("textbox", { name: "Elevation file", exact: true })
    ).toHaveValue(`${profile}/elevation.tif`);
    await application.evaluate(({ dialog }, directory) => {
        dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [directory]
        });
    }, profile);
    await dialog
        .getByRole("button", { name: "Browse Output folder", exact: true })
        .click();
    await expect(
        dialog.getByRole("textbox", { name: "Output folder", exact: true })
    ).toHaveValue(profile);
    await application.evaluate(({ dialog }) => {
        dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    await dialog
        .getByRole("button", { name: "Browse Elevation file", exact: true })
        .click();
    await expect(
        dialog.getByRole("textbox", { name: "Elevation file", exact: true })
    ).toHaveValue(`${profile}/elevation.tif`);
    await save.click();
    await expect(dialog).toBeHidden();

    // The next plugin operation receives the new values, before any restart.
    const probe = await page.evaluate(async () =>
        window.images!.executeRibbonAction("example.preferences", "probe")
    );
    expect(JSON.parse(probe.message!)).toMatchObject({
        size: 256,
        window: "uniform",
        enabled: true,
        title: "My recipe",
        folder: profile
    });
    await page.reload();
    await clickRibbon(page, "Settings");
    await processing.click();
    await expect(size).toHaveValue("256");

    // Invalid drafts remain open and do not replace the saved settings.
    await size.fill("12");
    await save.click();
    await expect(dialog.getByRole("alert")).toContainText(
        "Invalid value for Output size"
    );
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await clickRibbon(page, "Settings");
    await processing.click();
    await expect(size).toHaveValue("256");

    await dialog
        .getByRole("button", { name: "Restore defaults", exact: true })
        .click();
    await expect(size).toHaveValue("128");
    await save.click();
    await clickRibbon(page, "Settings");
    await paths.click();
    await expect(
        dialog.getByRole("textbox", { name: "Recipe title", exact: true })
    ).toHaveValue("My recipe");
    await dialog
        .getByRole("button", { name: "Restore defaults", exact: true })
        .click();
    await save.click();
    await expect
        .poll(async () => {
            const status = await page.evaluate(() => window.images!.plugins());
            return status.plugins.find(
                plugin => plugin.id === "example.preferences"
            )!.parameters!.title;
        })
        .toBe("Example");
});
