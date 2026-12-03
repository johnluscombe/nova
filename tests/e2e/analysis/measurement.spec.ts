import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    pluginFiles: {
        "measure/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.measure",
            name: "Measurement fixture",
            main: "index.ts",
            extensions: ["measure"]
        }),
        "measure/index.ts": `export default { open() { return { width: 100, height: 100, axes: { row: { label: 'Down range', unit: 'm', origin: 100, spacing: -2 }, column: { label: 'Cross range', unit: 'm', origin: 20, spacing: 3 } }, previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="gray"/></svg>').toString('base64') }; } };`
    }
});

test("distance, angle and area use source axes and can be cleared or closed", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "grid.measure");

    await writeFile(file, "fixture");
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "grid.measure",
        exact: true
    });
    const image = widget.getByRole("img", {
        name: "grid.measure",
        exact: true
    });

    await expect(image).toBeVisible();

    const clickPoint = async (column: number, row: number) => {
        const bounds = (await image.boundingBox())!;
        await page.mouse.click(
            bounds.x + (column / 100) * bounds.width,
            bounds.y + (row / 100) * bounds.height
        );
    };

    // Use known axis spacing to verify physical distance, then exercise angle and area tools.
    await clickRibbon(page, "Measure");
    await page.getByRole("menuitem", { name: "Distance", exact: true }).click();
    await clickPoint(15, 15);
    await clickPoint(35, 15);

    const status = widget.locator(".measurement-readout");
    const value = status.locator(".measurement-value");

    // Browser pointer coordinates round to screen pixels; numerical precision is tested separately.
    await expect(value).toContainText(" m");
    expect(
        Math.abs(parseFloat((await value.innerText()).replaceAll(",", "")) - 60)
    ).toBeLessThan(1);

    await widget
        .getByRole("button", { name: "Clear measurement", exact: true })
        .click();

    await expect(widget.locator(".measurement-overlay circle")).toHaveCount(0);

    await clickRibbon(page, "Measure");
    await page.getByRole("menuitem", { name: "Angle", exact: true }).click();
    await clickPoint(15, 35);
    await clickPoint(15, 15);
    await clickPoint(35, 15);

    await expect(value).toContainText("°");
    expect(Math.abs(parseFloat(await value.innerText()) - 90)).toBeLessThan(2);

    await clickRibbon(page, "Measure");
    await page.getByRole("menuitem", { name: "Area", exact: true }).click();

    for (const [column, row] of [
        [15, 15],
        [35, 15],
        [35, 35],
        [15, 35]
    ]) {
        await clickPoint(column!, row!);
    }

    await widget.locator(".measurement-overlay").press("Enter");

    await expect(value).toContainText("m²");
    expect(
        Math.abs(
            parseFloat((await value.innerText()).replaceAll(",", "")) - 2400
        )
    ).toBeLessThan(100);

    await widget.locator(".measurement-overlay").press("Escape");

    await expect(widget.locator(".measurement-overlay")).toHaveCount(0);
});
