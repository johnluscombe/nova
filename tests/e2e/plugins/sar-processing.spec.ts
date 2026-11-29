import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createScenario, chooseFile } from "../support/helpers";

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
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeDisabled();
    await createScenario(application, page, profile);
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();

    // Cancelling the source dialog leaves the workspace ready for another action.
    await application.evaluate(({ dialog }) => {
        dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    await page.getByRole("button", { name: "Form SICD", exact: true }).click();
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeEnabled();

    const sicd = path.join(profile, "formed.sicd");
    await chooseFile(
        application,
        path.resolve("examples/data/cphd/point-target.cphd")
    );
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, sicd);
    await page.getByRole("button", { name: "Form SICD", exact: true }).click();
    await expect(
        page
            .getByRole("article", { name: "formed.sicd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 60_000 });

    // Feed the newly formed complex image into detected-product generation.
    await page
        .getByRole("tab", { name: "SAR Processing", exact: true })
        .click();
    await chooseFile(application, sicd);
    const sidd = path.join(profile, "detected.sidd");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, sidd);
    await page
        .getByRole("button", { name: "Create SIDD", exact: true })
        .click();
    await expect(
        page
            .getByRole("article", { name: "detected.sidd", exact: true })
            .getByRole("img")
            .first()
    ).toBeVisible({ timeout: 60_000 });
    expect(
        (await page.evaluate(() => window.images!.plugins())).errors
    ).toEqual([]);
});
