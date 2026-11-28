import { test as base, expect } from "../support/fixtures";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const test = base.extend({
    profile: async ({ profile }, use) => {
        await writeFile(
            path.join(profile, "window-state.json"),
            JSON.stringify({
                x: 80,
                y: 90,
                width: 800,
                height: 500,
                maximized: true
            })
        );
        await use(profile);
    }
});

test("restores a maximized application and retains its normal window size", async ({
    application
}) => {
    const page = await application.firstWindow();

    await expect
        .poll(() =>
            application.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0]!.isMaximized()
            )
        )
        .toBe(true);
    await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.unmaximize()
    );
    await expect
        .poll(() =>
            application.evaluate(({ BrowserWindow }) => {
                const bounds = BrowserWindow.getAllWindows()[0]!.getBounds();
                // Windows may adjust the frameless resize border by a few DIP pixels.
                return Math.max(
                    Math.abs(bounds.width - 800),
                    Math.abs(bounds.height - 500)
                );
            })
        )
        .toBeLessThanOrEqual(4);

    const platform = await application.evaluate(() => process.platform);

    if (platform !== "darwin") {
        await expect(
            page.getByRole("button", { name: "Maximize window", exact: true })
        ).toBeVisible();

        await page
            .getByRole("button", { name: "Maximize window", exact: true })
            .click();

        await expect(
            page.getByRole("button", { name: "Restore window", exact: true })
        ).toBeVisible();
    }
});
