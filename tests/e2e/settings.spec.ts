import { test, expect } from "./fixtures";
import { clickRibbon } from "./helpers";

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

test("scientific plugin settings have their own tab and save independently of appearance", async ({
    application
}) => {
    const page = await application.firstWindow();
    // Emulate the CSS viewport: macOS can clamp native window sizes to the
    // runner's display, leaving General scrollable despite setContentSize.
    await page.setViewportSize({ width: 1000, height: 1000 });
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(1000);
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

test("settings remain usable when a short viewport requires both tabs to scroll", async ({
    application
}) => {
    const page = await application.firstWindow();
    await page.setViewportSize({ width: 1000, height: 600 });
    await clickRibbon(page, "Settings");
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    await expect(
        settings.locator('.settings-panel[aria-label="Scientific Imagery"]')
    ).toHaveCount(1);
    // Clicking waits for the dialog's opening animation to finish before measuring.
    await settings.getByRole("tab", { name: "General", exact: true }).click();
    const bounds = await settings.boundingBox();

    for (const tab of ["General", "Scientific Imagery"]) {
        await settings.getByRole("tab", { name: tab, exact: true }).click();
        expect(await settings.boundingBox()).toEqual(bounds);
        expect(
            await settings
                .getByRole("tabpanel", { name: tab, exact: true })
                .evaluate(panel => panel.scrollHeight - panel.clientHeight)
        ).toBeGreaterThan(0);
        await expect(
            settings.getByRole("button", { name: "Save", exact: true })
        ).toBeInViewport();
        await expect(
            settings.getByRole("button", { name: "Cancel", exact: true })
        ).toBeInViewport();
    }
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(settings).not.toBeVisible();
});
