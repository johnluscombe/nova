import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test.use({
    pluginFiles: {
        "pixels/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.linked-pixels",
            name: "Linked pixels",
            main: "index.ts",
            extensions: ["pixel"]
        }),
        "pixels/index.ts": `export default {
        open(file, parameters, scaling = 'amplitude') {
            const width = file.includes('large') ? 80 : 40, height = width / 2;
            return { width, height, scaling, scalingOptions: ['amplitude', 'real'], previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="navy"/></svg>').toString('base64') };
        },
        readPixel(file, row, column, parameters, scaling = 'amplitude') {
            const width = file.includes('large') ? 80 : 40;
            return { value: (row * width + column) * (scaling === 'real' ? -1 : 1), valueLabel: scaling === 'real' ? 'Real component' : 'Source amplitude' };
        }
    };`
    }
});

test("linked Pixel Values inspect each source grid and toggle together", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    for (const name of ["first.pixel", "large.pixel"]) {
        const file = path.join(profile, name);

        await writeFile(file, "pixel fixture");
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
        name: "first.pixel",
        exact: true
    });
    const second = page.getByRole("article", {
        name: "large.pixel",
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
    await clickRibbon(page, "Pixel Values");

    const hover = async () => {
        const viewport = first.locator(".slice-viewport");
        await viewport.hover();
        const bounds = (await viewport.boundingBox())!;
        const scale = Math.min(bounds.width / 40, bounds.height / 20);
        await page.mouse.move(
            bounds.x + (bounds.width - 40 * scale) / 2 + 10.5 * scale,
            bounds.y + (bounds.height - 20 * scale) / 2 + 5.5 * scale
        );
    };

    await hover();

    await expect(first.getByRole("status")).toContainText("Row 5 · Column 10");
    await expect(first.getByRole("status")).toContainText(
        "Source amplitude: 210"
    );
    await expect(second.getByRole("status")).toContainText(
        "Row 11 · Column 21"
    );
    await expect(second.getByRole("status")).toContainText(
        "Source amplitude: 901"
    );

    await second
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });

    await expect(
        page.getByRole("button", { name: "Pixel Values", exact: true })
    ).toHaveAttribute("aria-pressed", "true");

    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();

    await expect(
        page.getByRole("menuitemradio", { name: "Real", exact: true })
    ).toHaveCount(0);
    await expect(
        second.getByRole("img", { name: "large.pixel", exact: true })
    ).toBeVisible();

    await hover();

    await expect(second.getByRole("status")).toContainText(
        "Real component: -901"
    );
    await expect(first.getByRole("status")).toContainText(
        "Source amplitude: 210"
    );

    await page.getByRole("region", { name: "Workspace ribbon" }).hover();

    await expect(first.locator(".pixel-readout")).toHaveCount(0);
    await expect(second.locator(".pixel-readout")).toHaveCount(0);

    await clickRibbon(page, "Pixel Values");
    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });

    await expect(
        page.getByRole("button", { name: "Pixel Values", exact: true })
    ).toHaveAttribute("aria-pressed", "false");

    await hover();

    await expect(second.locator(".pixel-readout")).toHaveCount(0);

    await clickRibbon(page, "Pixel Values");
    await second
        .getByRole("button", { name: "Unlink window large.pixel", exact: true })
        .click();
    await hover();

    await expect(first.getByRole("status")).toContainText(
        "Source amplitude: 210"
    );
    await expect(second.locator(".pixel-readout")).toHaveCount(0);
});
