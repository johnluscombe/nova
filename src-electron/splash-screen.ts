import { readFileSync } from "node:fs";
import path from "node:path";
import { BrowserWindow } from "electron";
import type { ClassificationMarking } from "../src/types/classification";
import { expandClassificationLabel } from "../src/utils/classification";

/**
 * Escape administrator-provided text before placing it in the splash HTML.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Escape administrator-provided text before placing it in the splash
 * HTML.
 */
function escapeHtml(value: string): string {
    return value.replace(
        /[&<>"']/g,
        character =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]!
    );
}

/**
 * Show a sandboxed startup window until the main renderer is ready.
 *
 * @param mainWindow - Main window whose readiness controls the splash
 * lifetime.
 * @param assetsDirectory - Location of the bundled splash template and
 * artwork.
 * @param marking - Optional administrator-configured application
 * classification.
 * @returns The splash window, for observing its startup lifecycle.
 */
export function createSplashScreen(
    mainWindow: BrowserWindow,
    assetsDirectory: string,
    marking: ClassificationMarking | null
): BrowserWindow {
    const splash = new BrowserWindow({
        title: "Starting Nova Imagery",
        width: 600,
        height: 400,
        frame: false,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        show: false,
        backgroundColor: "#101c2b",
        skipTaskbar: true,
        webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false
        }
    });

    splash.setPosition(
        Math.round(
            mainWindow.getBounds().x + (mainWindow.getBounds().width - 600) / 2
        ),
        Math.round(
            mainWindow.getBounds().y + (mainWindow.getBounds().height - 400) / 2
        )
    );

    /** Close safely when startup completes, fails, or the main window closes. */
    const dismiss = () => {
        if (!splash.isDestroyed()) {
            splash.destroy();
        }
    };

    mainWindow.once("ready-to-show", dismiss);
    mainWindow.once("closed", dismiss);
    mainWindow.webContents.once("did-fail-load", dismiss);
    mainWindow.webContents.once("render-process-gone", dismiss);
    splash.once("closed", () => {
        mainWindow.removeListener("ready-to-show", dismiss);
        mainWindow.removeListener("closed", dismiss);
        if (!mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.removeListener("did-fail-load", dismiss);
            mainWindow.webContents.removeListener(
                "render-process-gone",
                dismiss
            );
        }
    });
    splash.once("ready-to-show", () => {
        if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            splash.showInactive();
        } else {
            dismiss();
        }
    });

    let banner;

    if (marking) {
        banner = `<div class="classification" style="background:${escapeHtml(marking.background)};color:${escapeHtml(marking.foreground)}">${escapeHtml(expandClassificationLabel(marking.label))}</div>`;
    } else {
        banner = "" as const;
    }
    const artwork = readFileSync(
        path.join(assetsDirectory, "splash/nova-imagery.png")
    ).toString("base64");
    const html = readFileSync(path.join(assetsDirectory, "splash.html"), "utf8")
        .replaceAll("{{classification}}", banner)
        .replace("{{artwork}}", artwork);

    void splash
        .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
        .catch(dismiss);
    return splash;
}
