import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    pluginFiles: {
        "slice/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.linked-slices",
            name: "Linked slice test",
            main: "index.ts",
            extensions: ["slice"]
        }),
        "slice/index.ts": `export default {
        open(file, parameters, scaling = 'amplitude') {
            const large = file.includes('large');
            const width = large ? 80 : 40, height = large ? 40 : 20;
            return { width, height, scaling, scalingOptions: ['amplitude', 'real'], previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="navy"/></svg>').toString('base64') };
        },
        readSlice(file, orientation, index, parameters, scaling = 'amplitude') {
            const large = file.includes('large');
            return { points: [{ position: 0, value: scaling === 'real' ? -index : index }, { position: orientation === 'horizontal' ? (large ? 79 : 39) : (large ? 39 : 19), value: scaling === 'real' ? -index - 2 : index + 2 }], positionLabel: orientation === 'horizontal' ? 'Column (pixel)' : 'Row (pixel)', valueLabel: scaling === 'real' ? 'Real component' : 'Amplitude' };
        }
    };`
    }
});

test("linked slice previews follow relative source coordinates and open one labelled multi-line graph", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    for (const name of ["first.slice", "large.slice"]) {
        const file = path.join(profile, name);

        await writeFile(file, "slice fixture");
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

    const first = page.getByRole("article", {
        name: "first.slice",
        exact: true
    });
    const second = page.getByRole("article", {
        name: "large.slice",
        exact: true
    });

    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Arrange", exact: true }).click();

    const pair = page.getByRole("menuitem", {
        name: "Side by Side",
        exact: true
    });

    await pair.click();

    await expect(pair).toHaveCount(0);

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    // A linked slice should share its relative position while keeping each source's values.
    await clickRibbon(page, "Slice");

    const selector = first.getByRole("button", {
        name: "Horizontal slice selector for first.slice",
        exact: true
    });

    await selector.focus();
    await selector.press("ArrowUp");

    await expect(first.locator(".slice-index")).toHaveText("Row 9");
    await expect(second.locator(".slice-index")).toHaveText("Row 19");
    await expect(first.locator(".slice-line")).toBeVisible();
    await expect(second.locator(".slice-line")).toBeVisible();

    await selector.press("Enter");

    const graph = page.getByRole("article", {
        name: "Linked horizontal slice: first.slice + large.slice",
        exact: true
    });

    await expect(
        graph.getByRole("img", {
            name: "Amplitude by Column (pixel)",
            exact: true
        })
    ).toBeVisible();
    await expect(graph.locator("path[data-series]")).toHaveCount(2);
    await expect(
        graph.getByLabel("Slice series", { exact: true })
    ).toContainText("first.slice · row 9");
    await expect(
        graph.getByLabel("Slice series", { exact: true })
    ).toContainText("large.slice · row 19");

    const strokes = await graph
        .locator("path[data-series]")
        .evaluateAll(paths => paths.map(path => path.getAttribute("stroke")));

    expect(new Set(strokes).size).toBe(2);

    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();

    await expect(
        graph.getByRole("img", {
            name: "Real component by Column (pixel)",
            exact: true
        })
    ).toBeVisible();
    await expect(
        graph.getByLabel("Slice series", { exact: true })
    ).toContainText("Real component");

    await graph
        .getByRole("button", {
            name: "Close Linked horizontal slice: first.slice + large.slice",
            exact: true
        })
        .click();
    await second
        .getByRole("button", { name: "Unlink window large.slice", exact: true })
        .click();
    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await selector.focus();

    await expect(first.locator(".slice-line")).toBeVisible();
    await expect(second.locator(".slice-line")).toHaveCount(0);

    await selector.press("Escape");

    await expect(first.locator(".slice-line")).toHaveCount(0);
});
