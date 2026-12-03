import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";

// Opt in to testing a real external repository's compiled artifact.
const external = process.env.NOVA_EXTERNAL_PLUGIN;
const files = external
    ? Object.fromEntries(
          ["plugin.json", "index.js", "reader.py"].map(file => [
              `external-sdk/${file}`,
              readFileSync(path.resolve(external, file), "utf8")
          ])
      )
    : {};
test.use({ pluginFiles: files });
test("an SDK-built external plugin runs through injected Python and raw metadata services", async ({
    application,
    profile
}) => {
    test.skip(
        !external,
        "Set NOVA_EXTERNAL_PLUGIN to the external example's dist directory."
    );
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());
    expect(status.errors).toEqual([]);
    expect(status.plugins.some(plugin => plugin.id === "example.sdk")).toBe(
        true
    );
    await createWorkspace(application, page, profile);
    const source = path.join(profile, "example.sdkdemo");
    await writeFile(
        source,
        JSON.stringify({ title: "External example", value: 42 })
    );
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");
    const widget = page.getByRole("article", {
        name: "example.sdkdemo",
        exact: true
    });
    await expect(widget.getByRole("img").first()).toBeVisible({
        timeout: 30000
    });
    await clickRibbon(page, "Metadata");
    await expect(widget).toContainText("External example");
    await widget
        .getByRole("button", { name: "Raw source metadata", exact: true })
        .click();
    const dialog = page.getByRole("dialog", {
        name: "Raw source metadata",
        exact: true
    });
    await expect(dialog.getByLabel("Raw metadata document")).toContainText(
        '"value": 42'
    );
});
