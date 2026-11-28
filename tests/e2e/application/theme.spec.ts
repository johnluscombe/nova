import { test, expect } from "../support/fixtures";
import { clickRibbon } from "../support/helpers";

test("application color persists, supports dark mode, and resets to blue", async ({
    application
}) => {
    const page = await application.firstWindow();
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Purple", exact: true }).click();

    await expect(
        settings.getByRole("button", { name: "Purple", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
        settings.getByRole("button", { name: "Blue", exact: true })
    ).toHaveAttribute("aria-pressed", "false");

    await settings.getByRole("button", { name: "Light", exact: true }).click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator(".nova-titlebar")).toHaveCSS(
        "background-color",
        "rgb(98, 55, 125)"
    );
    await expect(page.locator("body")).toHaveCSS("--q-primary", "#7b1fa2");

    await page.reload();

    await expect(page.locator(".nova-titlebar")).toHaveCSS(
        "background-color",
        "rgb(98, 55, 125)"
    );

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Green", exact: true }).click();

    await expect(page.locator("body")).toHaveCSS("--q-primary", "#2e7d32");

    await settings.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(page.locator("body")).toHaveCSS("--q-primary", "#7b1fa2");

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Green", exact: true }).click();
    await settings.getByRole("button", { name: "Dark", exact: true }).click();

    await expect(page.locator("body")).toHaveCSS("--q-primary", "#2e7d32");
    await expect(page.locator("body")).toHaveClass(/body--dark/);
    expect(
        await page.evaluate(() => ({
            color: localStorage.getItem("nova.settings.color"),
            theme: localStorage.getItem("nova.settings.theme")
        }))
    ).toEqual({ color: "purple", theme: "light" });

    await page.keyboard.press("Escape");

    await expect(settings).not.toBeVisible();
    await expect(page.locator("body")).toHaveCSS("--q-primary", "#7b1fa2");
    await expect(page.locator("body")).toHaveClass(/body--light/);

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Dark", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--dark/);

    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator(".nova-titlebar")).toHaveCSS(
        "background-color",
        "rgb(48, 32, 63)"
    );

    await clickRibbon(page, "Settings");
    await settings
        .getByRole("button", { name: "Restore defaults", exact: true })
        .click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator("body")).toHaveCSS("--q-primary", "#1976d2");
});

test("theme changes are saved across reloads and Cancel preserves the active theme", async ({
    application
}) => {
    const page = await application.firstWindow();
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Dark", exact: true }).click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--dark/);
    await expect(page.locator(".ribbon")).toHaveCSS(
        "background-color",
        "rgb(32, 38, 48)"
    );

    await page.reload();

    await expect(page.locator("body")).toHaveClass(/body--dark/);

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Light", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--light/);

    await settings.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--dark/);

    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "Light", exact: true }).click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--light/);
    await expect(page.locator(".ribbon")).toHaveCSS(
        "background-color",
        "rgb(255, 255, 255)"
    );

    await page.emulateMedia({ colorScheme: "dark" });
    await clickRibbon(page, "Settings");
    await settings.getByRole("button", { name: "System", exact: true }).click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.locator("body")).toHaveClass(/body--dark/);

    await page.emulateMedia({ colorScheme: "light" });

    await expect(page.locator("body")).toHaveClass(/body--light/);
});
