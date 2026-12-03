import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { validateClassificationPolicy } from "../../../src/types/classification";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    classificationPolicy: validateClassificationPolicy({
        application: {
            label: "TRAINING // DEMO",
            background: "#008000",
            foreground: "#ffffff"
        },
        products: {
            enabled: true,
            styles: {
                "PRODUCT DEMO": { background: "#114488", foreground: "#ffffff" }
            }
        }
    }),
    pluginFiles: {
        "classification/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.classification",
            name: "Classification test",
            main: "index.ts",
            extensions: ["marked"]
        }),
        "classification/index.ts": `export default { open(file) { return { width: 40, height: 20, metadata: file.includes('unmarked') ? {} : { Classification: 'PRODUCT DEMO' }, previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="navy"/></svg>').toString('base64') }; } };`
    }
});

test("administrator banners surround the workspace and products without obscuring dialogs", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const applicationBanners = page.getByLabel(
        "Application classification: TRAINING // DEMO",
        { exact: true }
    );

    // Application policy surrounds the workspace independently of individual product markings.
    await expect(applicationBanners).toHaveCount(2);
    await expect(applicationBanners.first()).toHaveCSS(
        "background-color",
        "rgb(0, 128, 0)"
    );
    expect(
        await page.evaluate(() => Object.isFrozen(window.classificationPolicy))
    ).toBe(true);

    await createWorkspace(application, page, profile);

    for (const name of ["product.marked", "unmarked.marked"]) {
        const file = path.join(profile, name);

        await writeFile(file, "metadata fixture");
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const widget = page.getByRole("article", { name, exact: true });

        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible();
        await expect(
            widget.getByLabel("Product classification: PRODUCT DEMO", {
                exact: true
            })
        ).toHaveCount(name.startsWith("unmarked") ? 0 : 2);
    }

    await clickRibbon(page, "Settings");

    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });

    await expect(dialog).toBeVisible();
    await expect(applicationBanners.first()).toBeVisible();
    await expect(applicationBanners.last()).toBeVisible();

    const top = (await applicationBanners.first().boundingBox())!;
    const bottom = (await applicationBanners.last().boundingBox())!;
    const bounds = (await dialog.boundingBox())!;

    expect(bounds.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(bottom.y + 1);
    await expect(
        dialog.getByText("Classification", { exact: true })
    ).toHaveCount(0);
});
