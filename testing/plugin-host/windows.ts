import { expect, type ElectronApplication } from "@playwright/test";

/**
 * Wait for the application surface after any transient startup splash closes.
 *
 * @param application - Electron instance launched by an isolated test fixture.
 * @returns A promise resolved when firstWindow() can address the main UI.
 */
export async function waitForMainWindow(
    application: ElectronApplication
): Promise<void> {
    await expect
        .poll(async () => {
            for (const page of application.windows()) {
                if (
                    await page
                        .locator(".nova-titlebar")
                        .isVisible()
                        .catch(() => false)
                ) {
                    return true;
                }
            }
            return false;
        })
        .toBe(true);
    await expect
        .poll(() =>
            application.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows().some(
                    window => window.getTitle() === "Starting Nova Imagery"
                )
            )
        )
        .toBe(false);
}
