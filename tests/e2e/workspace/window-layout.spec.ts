import { writeFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import type { Locator, Page } from "@playwright/test";

/**
 * Select an arrangement command from the Home Window group.
 *
 * @param page - Playwright page displaying the application under test.
 * @param label - Human-readable label displayed without interpreting it as
 * markup.
 * @param menu - Menu used by arrange.
 */
async function arrange(page: Page, label: string, menu = "Arrange") {
    await page.getByRole("tab", { name: "Home", exact: true }).click();
    await page
        .getByRole("group", { name: "Window", exact: true })
        .getByRole("button", { name: menu, exact: true })
        .click();
    const item = page.getByRole("menuitem", { name: label, exact: true });
    await item.click();
    // Let the closing menu release pointer input before a synthetic drag.
    await expect(item).toHaveCount(0);
}

/**
 * Read geometry in workspace coordinates without depending on the native app's
 * screen position.
 *
 * @param window - Window used by relative.
 * @param canvas - Workspace or image canvas element used for source geometry.
 * @returns Geometry in workspace coordinates without depending on the native
 * app's screen position.
 */
async function relative(window: Locator, canvas: Locator) {
    const frame = (await window.boundingBox())!,
        area = (await canvas.boundingBox())!;
    return {
        x: (frame.x - area.x) / area.width,
        y: (frame.y - area.y) / area.height,
        width: frame.width / area.width,
        height: frame.height / area.height
    };
}

test("Home arrangements prefer linked pairs, support tile/cascade/restore and persist responsive snapping", async ({
    application,
    profile
}) => {
    test.setTimeout(60_000);
    await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setSize(1250, 950)
    );

    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const canvas = page.locator(".image-canvas");

    for (let i = 1; i <= 3; i++) {
        const file = path.join(profile, `layout-${i}.svg`);

        await writeFile(
            file,
            '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="navy"/></svg>'
        );
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");

        await expect(
            page.getByRole("img", { name: `layout-${i}.svg`, exact: true })
        ).toBeVisible();

        if (i < 3) {
            await page
                .getByRole("button", {
                    name: `Link window layout-${i}.svg`,
                    exact: true
                })
                .click();
        }
    }

    const first = page.getByRole("article", {
        name: "layout-1.svg",
        exact: true
    });
    const second = page.getByRole("article", {
        name: "layout-2.svg",
        exact: true
    });
    const third = page.getByRole("article", {
        name: "layout-3.svg",
        exact: true
    });
    const independent = await third.boundingBox();

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 25, y: 10 } });
    await arrange(page, "Side by Side");
    await expect
        .poll(() => relative(first, canvas))
        .toEqual({ x: 0, y: 0, width: 0.5, height: 1 });
    await expect
        .poll(() => relative(second, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });

    expect(await third.boundingBox()).toEqual(independent);
    await expect(
        first.getByRole("button", {
            name: "Unlink window layout-1.svg",
            exact: true
        })
    ).toBeVisible();

    await application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setSize(1450, 1050)
    );
    await expect
        .poll(() => relative(second, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    await arrange(page, "Restore Previous Layout");
    await expect
        .poll(async () => (await relative(first, canvas)).width)
        .toBeLessThan(0.5);
    await arrange(page, "Tile");

    const tiled = await Promise.all(
        [first, second, third].map(window => relative(window, canvas))
    );

    expect(
        tiled.reduce((area, rect) => area + rect.width * rect.height, 0)
    ).toBeCloseTo(1, 2);

    await arrange(page, "Minimize All");

    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(
        page
            .getByRole("group", { name: "Window", exact: true })
            .getByRole("button", { name: "Snap", exact: true })
    ).toBeDisabled();

    await arrange(page, "Restore All");

    await expect(page.getByRole("article")).toHaveCount(3);

    await arrange(page, "Cascade");
    await expect
        .poll(async () => (await relative(first, canvas)).height)
        .toBeCloseTo(0.7, 2);

    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 25, y: 10 } });

    const free = (await first.boundingBox())!;
    const title = (await first.locator(".widget-titlebar").boundingBox())!;
    const area = (await canvas.boundingBox())!;

    await page.mouse.move(title.x + 100, title.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + 3, area.y + 120, { steps: 4 });

    await expect(
        page.getByLabel("Window snap preview", { exact: true })
    ).toBeVisible();

    await page.mouse.up();
    await expect
        .poll(() => relative(first, canvas))
        .toEqual({ x: 0, y: 0, width: 0.5, height: 1 });

    const snappedTitle = (await first
        .locator(".widget-titlebar")
        .boundingBox())!;

    await page.mouse.move(snappedTitle.x + 100, snappedTitle.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.35, area.y + 160, {
        steps: 4
    });
    await page.mouse.up();

    await expect(
        page.getByLabel("Window snap preview", { exact: true })
    ).toHaveCount(0);

    await expect
        .poll(async () => (await first.boundingBox())!.width)
        .toBeCloseTo(free.width, 0);
    await expect
        .poll(async () => (await first.boundingBox())!.height)
        .toBeCloseTo(free.height, 0);
    await arrange(page, "Left Half", "Snap");
    await arrange(page, "Restore Window", "Snap");
    await expect
        .poll(async () => (await first.boundingBox())!.width)
        .toBeCloseTo(free.width, 0);
    await arrange(page, "Right Half", "Snap");
    await expect
        .poll(() => relative(first, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "New");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(first).toBeVisible();

    await expect
        .poll(() => relative(first, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    await arrange(page, "Restore Window", "Snap");
    await expect
        .poll(async () => (await first.boundingBox())!.width)
        .toBeCloseTo(free.width, 0);
});

test("edge overshoot and lost pointer capture still snap, and the top edge maximizes with drag-to-restore", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "snap.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="navy"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const window = page.getByRole("article", { name: "snap.svg", exact: true });
    const title = window.locator(".widget-titlebar");
    const canvas = page.locator(".image-canvas");
    const area = (await canvas.boundingBox())!;
    const original = (await window.boundingBox())!;
    const preview = page.getByLabel("Window snap preview", { exact: true });

    let header = (await title.boundingBox())!;

    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 3, area.y + 120, { steps: 4 });

    await expect(preview).toBeVisible();

    await page.mouse.move(area.x + area.width + 90, area.y + 120);

    await expect(preview).toBeVisible();

    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width / 2, area.y - 20, { steps: 4 });

    await expect(preview).toBeVisible();

    await page.mouse.move(area.x + area.width / 2, area.y - 45);

    await expect(preview).toBeVisible();

    await expect
        .poll(async () => (await preview.boundingBox())!.width)
        .toBeCloseTo(area.width, 0);
    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0, y: 0, width: 1, height: 1 });

    await expect(
        window.getByRole("button", { name: "Restore snap.svg", exact: true })
    ).toBeVisible();

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 200, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.35, area.y + 180, {
        steps: 4
    });
    await page.mouse.up();

    await expect(
        window.getByRole("button", { name: "Maximize snap.svg", exact: true })
    ).toBeVisible();

    await expect
        .poll(async () => (await window.boundingBox())!.width)
        .toBeCloseTo(original.width, 0);
    await expect
        .poll(async () => (await window.boundingBox())!.height)
        .toBeCloseTo(original.height, 0);

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await title.evaluate(el => {
        if (el.hasPointerCapture(1)) {
            el.releasePointerCapture(1);
        }
    });
    await page.mouse.move(area.x + 3, area.y + 140, { steps: 4 });

    await expect(preview).toBeVisible();

    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0, y: 0, width: 0.5, height: 1 });
});

test("window-edge contact snaps while the cursor stays inside the workspace, with a small-drag dead zone", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const file = path.join(profile, "contact.svg");

    await writeFile(
        file,
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="navy"/></svg>'
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const window = page.getByRole("article", {
        name: "contact.svg",
        exact: true
    });

    await expect(
        window.getByRole("img", { name: "contact.svg", exact: true })
    ).toBeVisible();

    // Arrangement commands select Home; measure against the same ribbon layout.
    await page.getByRole("tab", { name: "Home", exact: true }).click();

    const canvas = page.locator(".image-canvas");
    const title = window.locator(".widget-titlebar");
    const area = (await canvas.boundingBox())!;
    const free = (await window.boundingBox())!;
    const preview = page.getByLabel("Window snap preview", { exact: true });
    let header = (await title.boundingBox())!;

    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + 100, area.y + 162, { steps: 4 });

    await expect(preview).toBeVisible();

    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0, y: 0, width: 0.5, height: 1 });
    await arrange(page, "Restore Window", "Snap");

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(header.x + 95, header.y + 12);

    await expect(preview).toHaveCount(0);

    await page.mouse.up();
    await expect
        .poll(async () => (await window.boundingBox())!.width)
        .toBeCloseTo(free.width, 0);

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(
        area.x + area.width - free.width + 102,
        area.y + 192,
        { steps: 4 }
    );

    await expect(preview).toBeVisible();

    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    await arrange(page, "Restore Window", "Snap");

    header = (await title.boundingBox())!;
    await page.mouse.move(header.x + 100, header.y + 12);
    await page.mouse.down();
    await page.mouse.move(area.x + 250, area.y + 12, { steps: 4 });

    await expect(preview).toBeVisible();

    await expect
        .poll(async () => (await preview.boundingBox())!.width)
        .toBeCloseTo(area.width, 0);
    await page.mouse.up();
    await expect
        .poll(() => relative(window, canvas))
        .toEqual({ x: 0, y: 0, width: 1, height: 1 });
});
