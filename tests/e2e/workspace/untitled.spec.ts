import { existsSync } from "node:fs";
import { cp, readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { _electron as electron } from "@playwright/test";
import { collectCoverage } from "../support/coverage";
import { test, expect } from "../support/fixtures";
import { chooseFile, clickRibbon } from "../support/helpers";
import type { ElectronApplication, Page } from "@playwright/test";

test.use({
    ngaReader: false,
    nasaReader: false,
    nisarReader: false,
    capellaReader: false
});

/**
 * Native confirmation choices are deterministic and never block fixture
 * shutdown.
 *
 * @param application - Electron application under test.
 * @param response - Response received from the requested operation.
 */
async function choice(application: ElectronApplication, response: number) {
    await application.evaluate(({ dialog }, value) => {
        dialog.showMessageBox = async () => ({
            response: value,
            checkboxChecked: false
        });
    }, response);
}

test.beforeEach(async ({ application }) => choice(application, 1));
test.afterEach(async ({ application }) => choice(application, 1));

/**
 * Open a real SVG directly from a fresh untitled workspace.
 *
 * @param application - Electron application under test.
 * @param page - Playwright page displaying the application under test.
 * @param profile - Profile used by add image.
 * @returns Opened a real SVG directly from a fresh untitled workspace.
 */
async function addImage(
    application: ElectronApplication,
    page: Page,
    profile: string
) {
    const file = path.join(profile, "image.svg");
    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect width="16" height="12" fill="blue"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");
    await expect(
        page
            .getByRole("article", { name: "image.svg", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible();
    return file;
}

/**
 * Read persisted references from a closed SQLite connection, including the
 * private recovery copy.
 *
 * @param file - Local file or path used by this operation.
 * @returns Persisted references from a closed SQLite connection, including the
 * private recovery copy.
 */
function savedWindows(file: string): { path: string }[] {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
        const row = database
            .prepare(
                "SELECT windows FROM nova_workspace WHERE id = 'workspace'"
            )
            .get();
        return row ? JSON.parse(String(row.windows)) : [];
    } finally {
        database.close();
    }
}

test("images open immediately and Save Workspace assigns a filename without replacing their windows", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();
    await expect(
        page.getByText("Untitled workspace - Nova Imagery", { exact: true })
    ).toBeVisible();
    const image = await addImage(application, page, profile);
    await application.evaluate(({ dialog }) => {
        dialog.showSaveDialog = async () => ({
            canceled: true,
            filePath: ""
        });
    });
    await clickRibbon(page, "Save");
    await expect(
        page.getByText("Untitled workspace - Nova Imagery", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);

    const destination = path.join(profile, "study");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, destination);
    await clickRibbon(page, "Save");
    await expect(
        page.getByText("study.nova - Nova Imagery", { exact: true })
    ).toBeVisible();
    expect(savedWindows(destination + ".nova")[0]!.path).toBe(image);
    await expect(page.getByRole("article")).toHaveCount(1);
    await application.evaluate(({ dialog }) => {
        dialog.showSaveDialog = async () => {
            throw new Error("Saved workspaces must not prompt again");
        };
    });
    await page.keyboard.press(
        process.platform === "darwin" ? "Meta+s" : "Control+s"
    );
    await expect(
        page.getByRole("button", { name: "Save", exact: true })
    ).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
});

test("untitled layouts recover after reload and New supports Cancel and Discard", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const image = await addImage(application, page, profile);
    const recovery = path.join(
        await application.evaluate(({ app }) => app.getPath("userData")),
        "untitled-workspace.nova"
    );
    await expect
        .poll(() => savedWindows(recovery).map(window => window.path))
        .toEqual([image]);
    await collectCoverage(application);
    await page.reload();
    await expect(
        page
            .getByRole("article", { name: "image.svg", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible();
    await expect(
        page.getByText("Untitled workspace - Nova Imagery", { exact: true })
    ).toBeVisible();
    const old = await page.evaluate(() => window.workspace.restoreLast());
    await choice(application, 2);
    await clickRibbon(page, "New");
    await expect(page.getByRole("article")).toHaveCount(1);
    await choice(application, 1);
    await clickRibbon(page, "New");
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();
    await expect.poll(() => savedWindows(recovery)).toEqual([]);
    await expect(
        page.evaluate(async previous => {
            try {
                await window.workspace.saveWorkspace(null, [], previous);
                return "accepted";
            } catch (error) {
                return String(error);
            }
        }, old!.documentId)
    ).resolves.toContain("workspace has changed");
});

test("replacement prompts save the existing work or preserve it when a picker is cancelled", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const image = await addImage(application, page, profile);
    await choice(application, 0);
    await application.evaluate(({ dialog }) => {
        dialog.showSaveDialog = async () => ({
            canceled: true,
            filePath: ""
        });
    });
    await clickRibbon(page, "New");
    await expect(page.getByRole("article")).toHaveCount(1);
    const file = path.join(profile, "from-prompt.nova");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    await clickRibbon(page, "New");
    await expect(page.getByRole("article")).toHaveCount(0);
    expect(savedWindows(file)[0]!.path).toBe(image);
    await addImage(application, page, profile);
    await choice(application, 2);
    await chooseFile(application, file);
    await clickRibbon(page, "Open");
    await expect(
        page.getByText("Untitled workspace - Nova Imagery", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await choice(application, 1);
    await clickRibbon(page, "Open");
    await expect(
        page.getByText("from-prompt.nova - Nova Imagery", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
});

test("native window close can be cancelled without losing an untitled workspace", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await addImage(application, page, profile);
    await application.evaluate(({ dialog, BrowserWindow }) => {
        const state = globalThis as unknown as {
            workspaceClosePrompts: number;
        };
        state.workspaceClosePrompts = 0;
        dialog.showMessageBox = async () => {
            state.workspaceClosePrompts++;
            return { response: 2, checkboxChecked: false };
        };
        BrowserWindow.getAllWindows()[0]!.close();
    });
    await expect
        .poll(() =>
            application.evaluate(
                () =>
                    (globalThis as unknown as { workspaceClosePrompts: number })
                        .workspaceClosePrompts
            )
        )
        .toBe(1);
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeEnabled();
});

test("a fresh application recovers untitled work from disk and Discard on exit clears recovery", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const image = await addImage(application, page, profile);
    const userData = await application.evaluate(({ app }) =>
        app.getPath("userData")
    );
    const recovery = path.join(userData, "untitled-workspace.nova");
    await expect
        .poll(() => savedWindows(recovery).map(window => window.path))
        .toEqual([image]);
    const recoveredProfile = path.join(profile, "recovered-profile");
    await mkdir(recoveredProfile);
    await cp(recovery, path.join(recoveredProfile, "untitled-workspace.nova"));
    await cp(
        path.join(userData, "session.json"),
        path.join(recoveredProfile, "session.json")
    );
    const requireElectron = createRequire(
        path.resolve("src-electron/package.json")
    );
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        NOVA_TEST_PROFILE: recoveredProfile
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const recovered = await electron.launch({
        executablePath: requireElectron("electron") as string,
        args: [
            path.resolve("tests/e2e/support/electron-entry.ts"),
            "--no-splash"
        ],
        cwd: path.resolve("dist/electron/UnPackaged"),
        env: Object.fromEntries(
            Object.entries(env).filter(
                (entry): entry is [string, string] => entry[1] !== undefined
            )
        )
    });
    let closed = false;
    try {
        const restored = await recovered.firstWindow();
        await expect(
            restored.getByText("Untitled workspace - Nova Imagery", {
                exact: true
            })
        ).toBeVisible();
        await expect(
            restored
                .getByRole("article", { name: "image.svg", exact: true })
                .getByRole("img")
                .first()
        ).toBeVisible();
        await choice(recovered, 1);
        await collectCoverage(recovered);
        const closing = recovered.waitForEvent("close");
        await recovered.evaluate(({ app }) => app.quit());
        await closing;
        closed = true;
        expect(
            JSON.parse(
                await readFile(
                    path.join(recoveredProfile, "session.json"),
                    "utf8"
                )
            )
        ).toMatchObject({ lastWorkspace: null, untitled: false });
        expect(
            existsSync(path.join(recoveredProfile, "untitled-workspace.nova"))
        ).toBe(false);
    } finally {
        if (!closed) {
            await recovered.close();
        }
    }
});
