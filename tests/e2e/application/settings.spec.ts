import { test, expect } from "../support/fixtures";
import { clickRibbon } from "../support/helpers";

test("widget default dimensions save, cancel, and reset in General settings", async ({
    application
}) => {
    const page = await application.firstWindow();
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    const width = settings.getByRole("spinbutton", {
        name: "Default width (px)",
        exact: true
    });
    const height = settings.getByRole("spinbutton", {
        name: "Default height (px)",
        exact: true
    });

    await clickRibbon(page, "Settings");
    await width.fill("640");
    await height.fill("480");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await page.reload();
    await clickRibbon(page, "Settings");

    await expect(width).toHaveValue("640");
    await expect(height).toHaveValue("480");

    await width.fill("800");
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    await clickRibbon(page, "Settings");

    await expect(width).toHaveValue("640");

    await settings
        .getByRole("button", { name: "Restore defaults", exact: true })
        .click();

    await expect(width).toHaveValue("520");
    await expect(height).toHaveValue("360");

    await settings.getByRole("button", { name: "Save", exact: true }).click();
});

test("formation-only settings are absent even when scientific readers are installed", async ({
    application
}) => {
    const page = await application.firstWindow();

    await clickRibbon(page, "Settings");

    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });

    await expect(
        settings.getByRole("tab", { name: "General", exact: true })
    ).toBeVisible();
    await expect(
        settings.getByRole("tab", { name: "Scientific Imagery", exact: true })
    ).toHaveCount(0);
    await expect(
        settings.getByText("CPHD image formation", { exact: true })
    ).toHaveCount(0);
    await expect(
        settings.getByRole("spinbutton", {
            name: "Pixel spacing (m)",
            exact: true
        })
    ).toHaveCount(0);

    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("Settings opens the current profile's plugins folder and reports file-manager errors", async ({
    application
}) => {
    const page = await application.firstWindow();
    const directory = await page.evaluate(
        async () => (await window.images!.plugins()).directory
    );
    await application.evaluate(({ shell }) => {
        shell.openPath = async directory =>
            `File manager unavailable: ${directory}`;
    });
    await clickRibbon(page, "Settings");
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    const button = settings.getByRole("button", {
        name: "Open Plugins Folder",
        exact: true
    });
    await button.click();
    await expect(settings.getByRole("alert")).toContainText(
        `File manager unavailable: ${directory}`
    );

    // A successful retry clears the error without closing Settings.
    await application.evaluate(({ shell }) => {
        shell.openPath = async () => "";
    });
    await button.click();
    await expect(settings.getByRole("alert")).toHaveCount(0);
    await expect(button).toBeEnabled();
    await expect(settings).toBeVisible();
});
