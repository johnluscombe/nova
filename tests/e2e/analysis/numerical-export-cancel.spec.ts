import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    pluginFiles: {
        "cancel/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.cancel-export",
            name: "Cancellation fixture",
            main: "index.ts",
            extensions: ["cancelnum"]
        }),
        "cancel/index.ts": `import {writeFile} from 'node:fs/promises';
    export default {
        open() { return {width:8,height:8,previewDataUrl:'data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/></svg>').toString('base64')}; },
        async exportNumerical(file, output, options) {
            await writeFile(output,'partial data');
            await new Promise((resolve,reject) => {
                if(options.signal.aborted) {reject(new Error('Cancelled'));return;}
                const timeout=setTimeout(resolve,60000);
                options.signal.addEventListener('abort',()=>{clearTimeout(timeout);reject(new Error('Cancelled'));},{once:true});
            });
        }
    };`
    }
});

test("exports can be cancelled from another ribbon tab without replacing files or leaving staging data", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const source = path.join(profile, "slow.cancelnum"),
        output = path.join(profile, "existing.npz");

    await writeFile(source, "source");
    await writeFile(output, "previous export");
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    await expect(
        page.getByRole("img", { name: "slow.cancelnum", exact: true })
    ).toBeVisible();

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);

    for (let index = 0; index < 2; index++) {
        await clickRibbon(page, "Export Data");
        await page
            .getByRole("menuitem", { name: "Whole image…", exact: true })
            .click();

        const progress = page.getByRole("status", {
            name: "Numerical export progress",
            exact: true
        });

        await expect(progress).toBeVisible();

        await expect
            .poll(async () =>
                (await readdir(profile)).some(file =>
                    file.startsWith(".nova-numerical-")
                )
            )
            .toBe(true);
        await page.getByRole("tab", { name: "Home", exact: true }).click();
        await progress
            .getByRole("button", { name: "Cancel Export", exact: true })
            .click();

        await expect(progress).toHaveCount(0);
        expect(await readFile(output, "utf8")).toBe("previous export");
        expect(
            (await readdir(profile)).filter(file =>
                file.startsWith(".nova-numerical-")
            )
        ).toEqual([]);
        await expect(page.getByRole("alert")).toHaveCount(0);
    }
});
