import type { Page } from "@playwright/test";
import { readdir, writeFile } from "node:fs/promises";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createScenario, chooseFile, clickRibbon } from "../support/helpers";

// Opt in with the independently built plugin and a scientific Python environment.
const external = process.env.NOVA_SAR_PLUGIN;
const pluginFiles: Record<string, string> = {};
if (external) {
    for (const file of readdirSync(external, {
        recursive: true,
        withFileTypes: true
    })) {
        if (!file.isFile() || file.name.endsWith(".pyc")) {
            continue;
        }
        const absolute = path.join(file.parentPath, file.name);
        const relative = path
            .relative(external, absolute)
            .split(path.sep)
            .join("/");
        pluginFiles[`sar-processing/${relative}`] = readFileSync(
            absolute,
            "utf8"
        );
    }
    const manifest = JSON.parse(pluginFiles["sar-processing/plugin.json"]!);
    manifest.parameters.python = process.env.NOVA_SAR_TEST_PYTHON ?? "python3";
    manifest.parameters.managedDependencies = false;
    pluginFiles["sar-processing/plugin.json"] = JSON.stringify(manifest);
}
test.use({ pluginFiles });

/** Reopen history through the external processing plugin's own ribbon. */
async function reopenChain(page: Page) {
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await page
        .getByRole("button", { name: "Processing Chain", exact: true })
        .click();
}

test("SAR processing forms a SICD, creates a SIDD, and opens both products", async ({
    application,
    profile
}) => {
    test.skip(
        !external,
        "Set NOVA_SAR_PLUGIN to the SAR processing dist directory."
    );
    test.setTimeout(120_000);
    const page = await application.firstWindow();
    const processingTab = page.getByRole("tab", {
        name: "SAR Processing",
        exact: true
    });
    await expect(processingTab).toHaveCount(0);
    await createScenario(application, page, profile);
    await expect(processingTab).toHaveCount(0);
    await chooseFile(
        application,
        path.resolve(
            "node_modules/@nova/nga-imagery-reader/examples/data/cphd/point-target.cphd"
        )
    );
    await clickRibbon(page, "Add Image");
    await expect(
        page
            .getByRole("article", { name: "point-target.cphd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 60_000 });
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeEnabled();
    await expect(
        page.getByRole("button", { name: "Create SIDD", exact: true })
    ).toBeDisabled();

    // Neither source nor save selection is part of processing.
    await application.evaluate(({ dialog }) => {
        dialog.showOpenDialog = async () => {
            throw new Error("Unexpected source picker");
        };
        dialog.showSaveDialog = async () => {
            throw new Error("Unexpected save dialog");
        };
    });
    await page.getByRole("button", { name: "Form SICD", exact: true }).click();
    await expect(
        page.getByRole("dialog", { name: "Processing progress", exact: true })
    ).toBeVisible();
    await expect(
        page
            .getByRole("article", {
                name: "point-target-formed.sicd",
                exact: true
            })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 60_000 });

    const chain = page.getByRole("complementary", {
        name: "Processing chain",
        exact: true
    });
    await expect(chain).toBeVisible();
    await expect(
        chain
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(7);
    await chain
        .getByRole("button", { name: "1. Input phase history", exact: true })
        .click();
    await expect(
        page
            .getByRole("article", {
                name: "point-target-formed-01-input.png",
                exact: true
            })
            .getByRole("img")
            .first()
    ).toBeVisible();
    await chain
        .getByRole("button", { name: "1. Input phase history", exact: true })
        .click();
    await expect(page.getByRole("article")).toHaveCount(3);
    await page
        .getByRole("button", {
            name: "Close point-target-formed.sicd",
            exact: true
        })
        .click();
    await expect(chain).toBeVisible();
    await chain
        .getByRole("button", { name: "7. Uncalibrated SICD", exact: true })
        .click();
    await expect(
        page
            .getByRole("article", {
                name: "point-target-formed.sicd",
                exact: true
            })
            .getByRole("img")
            .first()
    ).toBeVisible();
    await chain
        .getByRole("button", { name: "Close processing chain", exact: true })
        .click();
    await expect(chain).toBeHidden();
    await expect(
        page.getByRole("article", {
            name: "point-target-formed.sicd",
            exact: true
        })
    ).toBeVisible();
    await reopenChain(page);
    await expect(chain).toBeVisible();

    // Feed the newly formed complex image into detected-product generation.
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeDisabled();
    await expect(
        page.getByRole("button", { name: "Create SIDD", exact: true })
    ).toBeEnabled();
    await page
        .getByRole("button", { name: "Create SIDD", exact: true })
        .click();
    await expect(
        page
            .getByRole("article", {
                name: "point-target-formed-detected.sidd",
                exact: true
            })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 60_000 });
    await expect(
        chain
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(4);
    await expect(chain).toContainText("Ground-plane amplitude");
    await page
        .getByRole("button", {
            name: "Minimize point-target-formed-detected.sidd",
            exact: true
        })
        .click();
    await page
        .getByRole("article", { name: "point-target-formed.sicd", exact: true })
        .getByText("point-target-formed.sicd", { exact: true })
        .click();
    await reopenChain(page);
    await expect(
        chain
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(7);
    await page
        .getByRole("button", {
            name: "point-target-formed-detected.sidd",
            exact: true
        })
        .click();
    await reopenChain(page);
    await expect(
        chain
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(4);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const saved = path.join(profile, "saved.sidd");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, saved);
    await clickRibbon(page, "Save");
    await expect.poll(() => existsSync(saved)).toBe(true);
    expect(readFileSync(saved).subarray(0, 9).toString("ascii")).toBe(
        "NITF02.10"
    );
    // Saved products and restored scenarios recover history from the profile registry.
    await chooseFile(application, saved);
    await clickRibbon(page, "Add Image");
    await expect(
        page
            .getByRole("article", { name: "saved.sidd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 30_000 });
    await chain
        .getByRole("button", { name: "Close processing chain", exact: true })
        .click();
    await reopenChain(page);
    await expect(chain).toContainText("SIDD creation");
    await chooseFile(application, path.join(profile, "test.scenario"));
    await clickRibbon(page, "Open");
    await expect(
        page
            .getByRole("article", { name: "saved.sidd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 30_000 });
    await reopenChain(page);
    await expect(
        chain
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(4);
    expect(
        (await page.evaluate(() => window.images!.plugins())).errors
    ).toEqual([]);
});

test("processing reports overall progress and can be cancelled without leaving output", async ({
    application,
    profile
}) => {
    test.skip(
        !external,
        "Set NOVA_SAR_PLUGIN to the SAR processing dist directory."
    );
    test.setTimeout(60_000);
    const page = await application.firstWindow();
    await createScenario(application, page, profile);
    await chooseFile(
        application,
        path.resolve(
            "node_modules/@nova/nga-imagery-reader/examples/data/cphd/point-target.cphd"
        )
    );
    await clickRibbon(page, "Add Image");
    await expect(
        page
            .getByRole("article", { name: "point-target.cphd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 30_000 });
    // A deterministic long phase exercises actual child-process cancellation.
    await writeFile(
        path.join(profile, "plugins/sar-processing/backend/process.py"),
        [
            "import sys,time,json",
            "from pathlib import Path",
            "Path(sys.argv[3]).write_text('partial output')",
            "print('NOVA_PROGRESS '+json.dumps({'percent':42,'message':'Testing a long processing phase'}),file=sys.stderr,flush=True)",
            "time.sleep(30)",
            "print(json.dumps({'path':sys.argv[3]}))"
        ].join("\n")
    );
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await page.getByRole("button", { name: "Form SICD", exact: true }).click();
    const progress = page.getByRole("dialog", {
        name: "Processing progress",
        exact: true
    });
    await expect(progress).toContainText("Testing a long processing phase");
    await expect(progress).toContainText("39%");
    await progress.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(progress).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeEnabled();
    expect(await readdir(path.join(profile, "generated-products"))).toEqual([]);
});

test("SAR Processing follows the active product and leaves a hidden selected tab", async ({
    application,
    profile
}) => {
    test.skip(
        !external,
        "Set NOVA_SAR_PLUGIN to the SAR processing dist directory."
    );
    const page = await application.firstWindow();
    const processingTab = page.getByRole("tab", {
        name: "SAR Processing",
        exact: true
    });
    await createScenario(application, page, profile);
    await expect(processingTab).toHaveCount(0);

    await chooseFile(
        application,
        path.resolve(
            "node_modules/@nova/nga-imagery-reader/examples/data/cphd/point-target.cphd"
        )
    );
    await clickRibbon(page, "Add Image");
    const source = page.getByRole("article", {
        name: "point-target.cphd",
        exact: true
    });
    await expect(source.getByRole("img").first()).toBeVisible({
        timeout: 30000
    });
    await expect(processingTab).toBeVisible();

    await chooseFile(
        application,
        path.resolve("examples/data/raster/color-pattern.png")
    );
    await clickRibbon(page, "Add Image");
    const raster = page.getByRole("article", {
        name: "color-pattern.png",
        exact: true
    });
    await expect(raster.getByRole("img").first()).toBeVisible();
    await expect(processingTab).toHaveCount(0);

    // Keep both window titles accessible while exercising real window activation.
    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Arrange", exact: true }).click();
    await page
        .getByRole("menuitem", { name: "Side by Side", exact: true })
        .click();

    // Switching away from a selected contextual tab restores Home.
    await source
        .getByText("point-target.cphd", { exact: true })
        .first()
        .click();
    await processingTab.click();
    await raster
        .getByText("color-pattern.png", { exact: true })
        .first()
        .click();
    await expect(processingTab).toHaveCount(0);
    await expect(
        page.getByRole("tab", { name: "Home", exact: true })
    ).toHaveAttribute("aria-selected", "true");

    await page
        .getByRole("button", { name: "Close color-pattern.png", exact: true })
        .click();
    await expect(processingTab).toBeVisible();
    await page
        .getByRole("button", { name: "Close point-target.cphd", exact: true })
        .click();
    await expect(processingTab).toHaveCount(0);
});
