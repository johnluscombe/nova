import type { ElectronApplication } from "@playwright/test";
import type { BaseWindow, Dialog, MessageBoxOptions } from "electron";

/**
 * Default only unsaved-workspace confirmations to Discard in isolated tests.
 *
 * @param dialog - Dialog used by discard workspace prompts.
 */
export function discardWorkspacePrompts(
    dialog: Pick<Dialog, "showMessageBox">
) {
    const original = dialog.showMessageBox.bind(dialog);
    dialog.showMessageBox = async (
        windowOrOptions: BaseWindow | MessageBoxOptions,
        options?: MessageBoxOptions
    ) => {
        const settings = options ?? (windowOrOptions as MessageBoxOptions);
        if (settings.title === "Unsaved workspace") {
            const discard = settings.buttons?.indexOf("Discard") ?? -1;
            if (discard >= 0) {
                return { response: discard, checkboxChecked: false };
            }
        }
        return options
            ? original(windowOrOptions as BaseWindow, options)
            : original(windowOrOptions as MessageBoxOptions);
    };
}

/**
 * Override test-specific Cancel responses before closing the temporary
 * profile.
 *
 * @param application - Electron application under test.
 */
export async function closeTestApplication(application: ElectronApplication) {
    try {
        for (const page of application.windows()) {
            await page
                .evaluate(() => {
                    const api = (
                        window as unknown as {
                            images?: {
                                cancelRibbonAction?: () => Promise<boolean>;
                            };
                        }
                    ).images;
                    return api?.cancelRibbonAction?.();
                })
                .catch(() => {});
        }
        await application.evaluate(({ dialog }) => {
            dialog.showMessageBox = async () => ({
                response: 1,
                checkboxChecked: false
            });
        });
    } finally {
        await application.close();
    }
}
