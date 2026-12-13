import { it, expect, vi } from "vitest";
import {
    discardWorkspacePrompts,
    closeTestApplication
} from "../../../testing/plugin-host/dialogs";
import type { ElectronApplication } from "@playwright/test";
import type { Dialog, MessageBoxOptions } from "electron";

it("discards workspace confirmations for both Electron overloads and preserves other dialogs", async () => {
    const original = vi.fn(async () => ({
        response: 2,
        checkboxChecked: false
    }));
    const dialog = { showMessageBox: original } as unknown as Pick<
        Dialog,
        "showMessageBox"
    >;
    discardWorkspacePrompts(dialog);
    const options: MessageBoxOptions = {
        title: "Unsaved workspace",
        message: "Save?",
        buttons: ["Save Workspace", "Discard", "Cancel"]
    };
    expect((await dialog.showMessageBox(options)).response).toBe(1);
    expect(
        (await dialog.showMessageBox({} as Electron.BrowserWindow, options))
            .response
    ).toBe(1);
    expect(original).not.toHaveBeenCalled();
    await dialog.showMessageBox({
        title: "Other question",
        message: "Continue?"
    });
    expect(original).toHaveBeenCalledOnce();
    dialog.showMessageBox = async () => ({
        response: 0,
        checkboxChecked: false
    });
    expect((await dialog.showMessageBox(options)).response).toBe(0);
});

it("resets confirmation answers only at teardown and then closes normally", async () => {
    const dialog = {
        showMessageBox: async () => ({ response: 2, checkboxChecked: false })
    };
    const close = vi.fn();
    const application = {
        windows: () => [],
        evaluate: async (fn: (context: { dialog: typeof dialog }) => void) =>
            fn({ dialog }),
        close
    } as unknown as ElectronApplication;
    await closeTestApplication(application);
    expect((await dialog.showMessageBox()).response).toBe(1);
    expect(close).toHaveBeenCalledOnce();
});
