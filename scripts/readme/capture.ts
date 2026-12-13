import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
/** Capture the real Nova GUI using isolated preferences and synthetic source data. */
import { _electron as electron, expect, type Locator } from "@playwright/test";
import { chooseFile, clickRibbon } from "../../testing/plugin-host/helpers.ts";

const root = path.resolve(import.meta.dirname, "../..");
process.chdir(root);
const requireElectron = createRequire(
    path.join(root, "src-electron/package.json")
);
const temporary = process.platform === "darwin" ? "/private/tmp" : tmpdir();
const profile = await mkdtemp(path.join(temporary, "nova-readme-"));
const data = path.join(profile, "demo");
const output = path.join(root, "docs/images");
const configured = path.join(
    homedir(),
    ".nova",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python3"
);
const python =
    process.env.NOVA_TEST_PYTHON ??
    (existsSync(configured) ? configured : "python3");
const env: NodeJS.ProcessEnv = { ...process.env, NOVA_TEST_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;
await mkdir(output, { recursive: true });
execFileSync(python, ["scripts/readme/generate-data.py", data], {
    stdio: "inherit"
});
const application = await electron.launch({
    executablePath: requireElectron("electron") as string,
    args: [
        path.join(root, "tests/e2e/support/electron-entry.ts"),
        "--no-splash"
    ],
    cwd: path.join(root, "dist/electron/UnPackaged"),
    env: Object.fromEntries(
        Object.entries(env).filter(
            (entry): entry is [string, string] => entry[1] !== undefined
        )
    )
});

try {
    await application.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]!.setSize(1440, 960);
    });
    const page = await application.firstWindow();
    await page.evaluate(() =>
        localStorage.setItem("nova.settings.theme", "dark")
    );
    await page.reload();
    await application.evaluate(
        ({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        },
        path.join(profile, "Terrain study.nova")
    );
    await clickRibbon(page, "New");
    await clickRibbon(page, "Save");

    /**
     * Load a real source using the application's normal Add Image flow.
     *
     * @param name - Display name or stable key used to identify the target.
     * @returns Loaded a real source using the application's normal Add Image
     * flow.
     */
    async function openImage(name: string) {
        await chooseFile(application, path.join(data, name));
        await clickRibbon(page, "Add Image");
        const widget = page.getByRole("article", { name, exact: true });
        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible({ timeout: 30000 });
        return widget;
    }

    /**
     * Set a display palette through the same controls a user operates.
     *
     * @param name - Display name or stable key used to identify the target.
     */
    async function palette(name: string) {
        await clickRibbon(page, "Color Scale");
        const dialog = page.getByRole("dialog");
        await dialog
            .getByRole("combobox", { name: "Palette", exact: true })
            .click();
        await page.getByRole("option", { name, exact: true }).click();
        await dialog
            .getByRole("button", { name: "Apply", exact: true })
            .click();
        await expect(dialog).toHaveCount(0);
    }

    /**
     * Wait for rendered images and fonts, then capture without altering the
     * UI.
     *
     * @param name - Display name or stable key used to identify the target.
     */
    async function capture(name: string) {
        await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
                [...document.images]
                    .filter(image => image.offsetParent !== null)
                    .map(image => image.decode().catch(() => {}))
            );
        });
        await page.mouse.move(1438, 1);
        await page.screenshot({
            path: path.join(output, name),
            animations: "disabled",
            scale: "css"
        });
        console.log(`Captured docs/images/${name}`);
    }

    const terrain = await openImage("Terrain elevation.tif");
    await palette("Viridis");
    await terrain
        .getByRole("button", {
            name: "Maximize Terrain elevation.tif",
            exact: true
        })
        .click();
    await clickRibbon(page, "Axes");
    await clickRibbon(page, "Metadata");
    await clickRibbon(page, "Statistics");
    await expect(
        terrain.getByRole("region", { name: "Image statistics" })
    ).toBeVisible({ timeout: 30000 });
    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await capture("nova-workspace.png");

    // Compare two real windows with linked navigation and synchronized slice previews.
    await clickRibbon(page, "Statistics");
    await clickRibbon(page, "Metadata");
    await terrain
        .getByRole("button", {
            name: "Restore Terrain elevation.tif",
            exact: true
        })
        .click();
    await terrain
        .getByRole("button", {
            name: "Link window Terrain elevation.tif",
            exact: true
        })
        .click();
    const comparison = await openImage("Terrain comparison.tif");
    await comparison
        .getByRole("button", {
            name: "Link window Terrain comparison.tif",
            exact: true
        })
        .click();
    await clickRibbon(page, "Axes");
    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Arrange", exact: true }).click();
    await page
        .getByRole("menuitem", { name: "Side by Side", exact: true })
        .click();
    await clickRibbon(page, "Slice");
    const slice = comparison.getByRole("button", {
        name: "Horizontal slice selector for Terrain comparison.tif",
        exact: true
    });
    await slice.focus();
    await slice.press("ArrowUp");
    await expect(terrain.locator(".slice-line")).toBeVisible();
    await expect(comparison.locator(".slice-line")).toBeVisible();
    await capture("nova-linked-analysis.png");

    await chooseFile(application, path.join(data, "Surface measurements.mat"));
    await clickRibbon(page, "Add Image");
    const importer = page.getByRole("dialog", {
        name: "Data Import",
        exact: true
    });
    await expect(
        importer.getByRole("button", { name: "Preview", exact: true })
    ).toBeEnabled({ timeout: 30000 });
    await importer
        .getByRole("button", { name: "Preview", exact: true })
        .click();
    await expect(
        importer.getByRole("img", { name: "Data import preview", exact: true })
    ).toBeVisible({ timeout: 30000 });
    await capture("nova-data-import.png");
    await importer.getByRole("button", { name: "Cancel", exact: true }).click();

    await openImage("Terrain illustration.png");
    await clickRibbon(page, "Draw");
    const editor = page.getByRole("dialog");
    await editor
        .getByRole("combobox", { name: "Drawing shape", exact: true })
        .click();
    await page.getByRole("option", { name: "Rectangle", exact: true }).click();
    await editor.getByLabel("Outline color", { exact: true }).fill("#f6c859");
    await editor
        .getByLabel("Stroke width (source pixels)", { exact: true })
        .fill("4");
    const canvas = editor.getByLabel("Image editing preview", { exact: true });
    await expect(canvas).toBeVisible();
    await drawRectangle(canvas);
    await capture("nova-image-editor.png");

    /**
     * Add an actual annotation in the editor preview's displayed coordinates.
     *
     * @param canvas - Workspace or image canvas element used for source
     * geometry.
     */
    async function drawRectangle(canvas: Locator) {
        const box = (await canvas.boundingBox())!;
        await page.mouse.move(
            box.x + box.width * 0.3,
            box.y + box.height * 0.3
        );
        await page.mouse.down();
        await page.mouse.move(
            box.x + box.width * 0.62,
            box.y + box.height * 0.62,
            { steps: 12 }
        );
        await page.mouse.up();
    }
} finally {
    await application.close();
    await rm(profile, { recursive: true, force: true });
}
