import { test, expect } from "../support/fixtures";
import { previewPluginFiles } from "../support/preview-plugin";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    pluginFiles: {
        ...previewPluginFiles(),
        "histogram/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.histogram",
            name: "Histogram fixture",
            main: "index.ts",
            extensions: ["hist"]
        }),
        "histogram/index.ts": `export default {
        open(file, parameters, scaling = 'amplitude') { return { width: 8, height: 8, scaling, scalingOptions: ['amplitude', 'real'], previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/></svg>').toString('base64') }; },
        readRegion(file, polygon, parameters, scaling = 'amplitude') {
            const selected = Math.max(...polygon.map(point => point.column)) < 8;
            const counts = Array(256).fill(0);
            if (selected) counts[128] = 6; else { counts[0] = 10; counts[255] = 54; }
            return { statistics: { '50th percentile': selected ? 128 : 255 }, sampleCount: selected ? 6 : 64, sampled: false, valueLabel: scaling === 'real' ? 'Real component' : 'Amplitude', histogram: { edges: Array.from({length:257}, (_, index) => index), counts } };
        }
    };`
    }
});

test("source histograms compare linked images, rebin counts and follow polygon selections", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    // Load two linked sources so each histogram must retain its own sample counts.
    for (const name of ["first.hist", "second.hist"]) {
        const file = path.join(profile, name);

        await writeFile(file, "histogram fixture");
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const widget = page.getByRole("article", { name, exact: true });

        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible();

        await widget
            .getByRole("button", { name: `Link window ${name}`, exact: true })
            .click();
    }

    await clickRibbon(page, "Histogram");

    const dialog = page.getByRole("region", {
        name: "Image histograms",
        exact: true
    });

    await expect(
        dialog.getByRole("img", {
            name: "Histogram of first.hist (Amplitude)",
            exact: true
        })
    ).toBeVisible();
    await expect(
        dialog.getByRole("img", {
            name: "Histogram of second.hist (Amplitude)",
            exact: true
        })
    ).toBeVisible();
    await expect(
        dialog.getByText("64 finite source samples", { exact: true })
    ).toHaveCount(2);
    await expect(dialog.locator("rect[data-bin]")).toHaveCount(128);

    // Rebinning changes the number of bars without changing the underlying samples.
    await dialog
        .getByRole("combobox", { name: "Histogram bins", exact: true })
        .click();
    await page.getByRole("option", { name: "16", exact: true }).click();

    await expect(dialog.locator("rect[data-bin]")).toHaveCount(32);

    await dialog.getByRole("button", { name: "Percent", exact: true }).click();

    await expect(dialog.getByText("Samples (%)", { exact: true })).toHaveCount(
        2
    );

    await dialog
        .getByRole("button", { name: "Close histograms", exact: true })
        .click();

    await expect(dialog).toHaveCount(0);

    const widget = page.getByRole("article", {
        name: "second.hist",
        exact: true
    });

    // Select a region in one image and verify both linked histograms follow it.
    await clickRibbon(page, "Polygon");

    const viewport = widget.locator(".slice-viewport");
    const bounds = (await viewport.boundingBox())!;
    const scale = Math.min(bounds.width / 8, bounds.height / 8);
    const x = bounds.x + (bounds.width - 8 * scale) / 2;
    const y = bounds.y + (bounds.height - 8 * scale) / 2;

    for (const [column, row] of [
        [0.1, 0.1],
        [3.9, 0.1],
        [3.9, 7.9],
        [0.1, 7.9]
    ]) {
        await page.mouse.click(x + column! * scale, y + row! * scale);
    }

    await viewport.press("Enter");
    await clickRibbon(page, "Histogram");

    await expect(
        dialog.getByText("6 finite source samples", { exact: true })
    ).toHaveCount(2);
    await expect(dialog.getByText("Polygon 1", { exact: true })).toHaveCount(2);

    await dialog
        .getByRole("checkbox", { name: "Use selected polygons", exact: true })
        .click();

    await expect(
        dialog.getByText("64 finite source samples", { exact: true })
    ).toHaveCount(2);
});

test("preview-only histograms identify luminance values rather than original scientific samples", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    // A preview-only decoder must label luminance explicitly instead of claiming source values.
    const file = path.join(profile, "preview.preview");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/><rect width="4" height="8" fill="black"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "preview.preview",
        exact: true
    });

    await expect(
        widget.getByRole("img", { name: "preview.preview", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Histogram");

    const dialog = page.getByRole("region", {
        name: "Image histograms",
        exact: true
    });

    await expect(
        dialog.getByRole("img", {
            name: "Histogram of preview.preview (Preview luminance (0–255))",
            exact: true
        })
    ).toBeVisible();
    await expect(
        dialog.getByText("64 finite preview samples", { exact: true })
    ).toBeVisible();
    await expect(dialog.locator("rect[data-bin]")).toHaveCount(64);
});
