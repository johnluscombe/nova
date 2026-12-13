import { test, expect } from "../support/fixtures";
import { clickRibbon } from "../support/helpers";

test("Nova keeps blue and offers no application color picker", async ({
    application
}) => {
    const page = await application.firstWindow();
    await page.evaluate(() =>
        localStorage.setItem("nova.settings.color", "purple")
    );
    await page.reload();
    await clickRibbon(page, "Settings");
    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    await expect(
        settings.getByRole("group", { name: "Color", exact: true })
    ).toHaveCount(0);
    await expect(
        settings.getByRole("button", { name: "Purple", exact: true })
    ).toHaveCount(0);
    await settings.getByRole("button", { name: "Light", exact: true }).click();
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".nova-titlebar")).toHaveCSS(
        "background-color",
        "rgb(35, 76, 120)"
    );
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
