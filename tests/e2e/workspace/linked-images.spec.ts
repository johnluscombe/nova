import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test("selected image windows link zoom, pan and cursor, and retain membership in workspaces", async ({
    application,
    profile
}) => {
    test.setTimeout(90_000);
    await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setSize(1700, 1150)
    );

    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const canvas = (await page
        .getByRole("region", { name: "Image workspace" })
        .locator(".image-canvas")
        .boundingBox())!;

    for (let i = 1; i <= 3; i++) {
        const file = path.join(profile, `linked-${i}.svg`);

        await writeFile(
            file,
            `<svg xmlns="http://www.w3.org/2000/svg" width="${100 * i}" height="80"><rect width="100%" height="100%" fill="navy"/><circle cx="50" cy="40" r="15" fill="yellow"/></svg>`
        );
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const image = page.getByRole("article", {
            name: `linked-${i}.svg`,
            exact: true
        });

        await expect(
            image.getByRole("img", { name: `linked-${i}.svg`, exact: true })
        ).toBeVisible();

        const title = (await image.locator(".widget-titlebar").boundingBox())!;

        await page.mouse.move(title.x + 90, title.y + 12);
        await page.mouse.down();
        await page.mouse.move(
            canvas.x + (i === 2 ? 650 : 0) + 130,
            canvas.y + (i === 3 ? 460 : 0) + 50
        );
        await page.mouse.up();
    }

    const first = page.getByRole("article", {
        name: "linked-1.svg",
        exact: true
    });
    const second = page.getByRole("article", {
        name: "linked-2.svg",
        exact: true
    });
    const third = page.getByRole("article", {
        name: "linked-3.svg",
        exact: true
    });

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Zoom In");

    await expect(first.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1.25"
    );
    await expect(second.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1"
    );
    await expect(first.getByLabel("Zoom level")).toHaveText("125%");
    await expect(second.getByLabel("Zoom level")).toHaveText("100%");
    await expect(third.getByLabel("Zoom level")).toHaveText("100%");

    await clickRibbon(page, "Zoom Out");

    await expect(first.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1"
    );

    await first
        .getByRole("button", { name: "Link window linked-1.svg", exact: true })
        .click();
    await second
        .getByRole("button", { name: "Link window linked-2.svg", exact: true })
        .click();
    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Zoom In");

    await expect(first.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1.25"
    );
    await expect(second.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1.25"
    );
    await expect(third.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1"
    );

    const viewport = (await first.locator(".slice-viewport").boundingBox())!;

    await page.mouse.move(
        viewport.x + viewport.width / 2,
        viewport.y + viewport.height / 2
    );
    await page.mouse.down();
    await page.mouse.move(
        viewport.x + viewport.width / 2 + 35,
        viewport.y + viewport.height / 2 + 10,
        { steps: 4 }
    );
    await page.mouse.up();

    const centers = async () =>
        Promise.all(
            [first, second].map(image =>
                image.locator(".slice-viewport").evaluate(element => {
                    const img = element.querySelector("img")!;
                    return (
                        (element.clientWidth / 2 - parseFloat(img.style.left)) /
                        parseFloat(img.style.width)
                    );
                })
            )
        );

    await expect
        .poll(async () => {
            const [a, b] = await centers();
            return Math.abs(a! - b!);
        })
        .toBeLessThan(0.001);

    expect((await centers())[0]).toBeLessThan(0.5);

    await page.mouse.move(
        viewport.x + viewport.width / 2,
        viewport.y + viewport.height / 2
    );

    await expect(first.getByLabel("Linked image cursor")).toBeVisible();
    await expect(second.getByLabel("Linked image cursor")).toBeVisible();
    await expect(third.getByLabel("Linked image cursor")).toHaveCount(0);

    await second
        .getByRole("button", {
            name: "Unlink window linked-2.svg",
            exact: true
        })
        .click();
    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 70, y: 12 } });
    await clickRibbon(page, "Fit");

    await expect(first.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1"
    );
    await expect(second.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1.25"
    );

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        first.getByRole("button", {
            name: "Unlink window linked-1.svg",
            exact: true
        })
    ).toBeVisible();
    await expect(
        second.getByRole("button", {
            name: "Link window linked-2.svg",
            exact: true
        })
    ).toBeVisible();
    await expect(second.locator(".slice-viewport")).toHaveAttribute(
        "data-zoom",
        "1.25"
    );
});

test.describe("scientific image navigation", () => {
    test.use({
        pluginFiles: {
            "zoom/plugin.json": JSON.stringify({
                apiVersion: 1,
                id: "test.zoom",
                name: "Test Radar",
                main: "index.ts",
                extensions: ["zoom"],
                imageTab: "Test Radar"
            }),
            "zoom/index.ts": `export default { open() { return { width: 100, height: 50, previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="blue"/></svg>').toString('base64') }; } };`
        }
    });

    test("ribbon and wheel zoom work without linking a scientific image", async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();

        await createWorkspace(application, page, profile);

        const file = path.join(profile, "radar.zoom");

        await writeFile(file, "fixture");
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        const viewport = page.locator(".slice-viewport");

        await clickRibbon(page, "Zoom In");

        await expect(viewport).toHaveAttribute("data-zoom", "1.25");

        await viewport.hover();
        await page.mouse.wheel(0, -80);
        await expect
            .poll(async () => Number(await viewport.getAttribute("data-zoom")))
            .toBeGreaterThan(1.25);
        await clickRibbon(page, "Fit");

        await expect(viewport).toHaveAttribute("data-zoom", "1");
        await expect(page.getByLabel("Zoom level")).toHaveText("100%");
        await expect(
            page.getByRole("button", { name: "Zoom Out", exact: true })
        ).toBeDisabled();
        await expect(
            page.getByRole("button", {
                name: "Link window radar.zoom",
                exact: true
            })
        ).toHaveAttribute("aria-pressed", "false");
    });
});
