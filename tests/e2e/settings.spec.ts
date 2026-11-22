import { test, expect } from "./fixtures";
import { clickRibbon } from "./helpers";

test("scientific plugin settings have their own tab and save independently of appearance", async ({
    application
}) => {
    const page = await application.firstWindow();
    // Give General enough room to fit, while the longer plugin page still scrolls.
    await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setContentSize(1000, 800)
    );
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });

    await clickRibbon(page, "Settings");
    await expect(
        settings.locator('.settings-panel[aria-label="Scientific Imagery"]')
    ).toHaveCount(1);
    await settings.getByRole("tab", { name: "General", exact: true }).click();
    const generalBounds = (await settings.boundingBox())!;
    expect(generalBounds.width).toBe(640);
    expect(
        await settings
            .getByRole("tabpanel", { name: "General", exact: true })
            .evaluate(panel => panel.scrollHeight - panel.clientHeight)
    ).toBe(0);
    await expect(
        settings.getByRole("button", { name: "Dark", exact: true })
    ).toBeVisible();
    await expect(
        settings.getByRole("spinbutton", {
            name: "Pixel spacing (m)",
            exact: true
        })
    ).not.toBeVisible();
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();
    expect(await settings.boundingBox()).toEqual(generalBounds);
    expect(
        await settings
            .getByRole("tabpanel", { name: "Scientific Imagery", exact: true })
            .evaluate(panel => panel.scrollHeight - panel.clientHeight)
    ).toBeGreaterThan(0);
    await expect(
        settings.getByRole("button", { name: "Save", exact: true })
    ).toBeInViewport();
    await expect(
        settings.getByRole("button", { name: "Dark", exact: true })
    ).not.toBeVisible();
    await settings
        .getByRole("spinbutton", { name: "Pixel spacing (m)", exact: true })
        .fill("0.5");
    await settings
        .getByRole("spinbutton", {
            name: "SIDD pixel spacing (m)",
            exact: true
        })
        .fill("2");
    await settings.getByRole("tab", { name: "General", exact: true }).click();
    expect(await settings.boundingBox()).toEqual(generalBounds);
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();
    await expect(
        settings.getByRole("spinbutton", {
            name: "Pixel spacing (m)",
            exact: true
        })
    ).toHaveValue("0.5");
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await clickRibbon(page, "Settings");
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();
    await expect(
        settings.getByRole("spinbutton", {
            name: "SIDD pixel spacing (m)",
            exact: true
        })
    ).toHaveValue("2");
    await settings
        .getByRole("spinbutton", {
            name: "SIDD pixel spacing (m)",
            exact: true
        })
        .fill("4");
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    await clickRibbon(page, "Settings");
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();
    await expect(
        settings.getByRole("spinbutton", {
            name: "SIDD pixel spacing (m)",
            exact: true
        })
    ).toHaveValue("2");
});
