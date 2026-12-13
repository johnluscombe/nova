import { test, expect } from "../support/fixtures";

test("Help opens an offline manual with navigation and search and reuses its window", async ({
    application
}) => {
    const page = await application.firstWindow();
    const helpGroup = page.getByRole("group", { name: "Help", exact: true });
    const opened = application.waitForEvent("window");

    await helpGroup.getByRole("button", { name: "Help", exact: true }).click();

    const manual = await opened;

    await expect(manual).toHaveTitle("Nova Imagery User Manual");
    expect(manual.url()).toMatch(/^file:.*help\/index\.html/);
    await expect(
        manual.getByRole("heading", { name: "Getting started", exact: true })
    ).toBeVisible();

    await manual.screenshot({ path: test.info().outputPath("manual.png") });

    await expect(manual.locator(".chapter-content img")).toBeVisible();
    expect(
        await manual
            .locator(".chapter-content img")
            .evaluate(image => (image as HTMLImageElement).naturalWidth)
    ).toBeGreaterThan(0);
    expect(await manual.evaluate(() => typeof window.images)).toBe("undefined");
    await expect(
        manual.getByRole("columnheader", { name: "Location", exact: true })
    ).toBeVisible();

    await manual
        .locator(".chapter-content")
        .getByRole("link", { name: "Scientific imagery", exact: true })
        .click();

    await expect(
        manual.getByRole("heading", { name: "Scientific imagery", exact: true })
    ).toBeVisible();
    await expect(
        manual.locator("article:not([hidden]) pre").first()
    ).toContainText("python -m venv");

    await manual.goBack();

    const chapters = manual.getByRole("navigation", { name: "Chapters" });

    await chapters
        .getByRole("link", { name: "Polygon regions and slices" })
        .click();

    await expect(
        manual.getByRole("heading", {
            name: "Polygon regions and slices",
            exact: true
        })
    ).toBeVisible();

    await manual.goBack();

    await expect(
        manual.getByRole("heading", { name: "Getting started", exact: true })
    ).toBeVisible();

    await manual.goForward();

    await expect(
        manual.getByRole("heading", {
            name: "Polygon regions and slices",
            exact: true
        })
    ).toBeVisible();
    await expect(
        manual.getByText(
            "Backspace or Delete removes the last draft vertex. Escape cancels the draft.",
            { exact: true }
        )
    ).toBeVisible();

    await manual
        .getByRole("searchbox", { name: "Search the manual" })
        .fill("CPHD channel selection");

    await expect(
        manual.getByRole("heading", { name: "Search results", exact: true })
    ).toBeVisible();

    await manual
        .getByRole("region", { name: "Search results" })
        .getByRole("link", { name: "Scientific imagery", exact: true })
        .click();

    await expect(
        manual.getByRole("heading", { name: "Scientific imagery", exact: true })
    ).toBeVisible();

    await manual.reload();

    await expect(
        manual.getByRole("heading", { name: "Scientific imagery", exact: true })
    ).toBeVisible();

    await manual
        .getByRole("searchbox", { name: "Search the manual" })
        .fill("zzzz-no-match");

    await expect(manual.getByRole("status")).toContainText("0 chapters match");

    await manual.getByRole("searchbox", { name: "Search the manual" }).fill("");
    await application.evaluate(({ BrowserWindow }) => {
        const help = BrowserWindow.getAllWindows().find(
            window => window.getTitle() === "Nova Imagery User Manual"
        )!;
        help.minimize();
    });
    await helpGroup.getByRole("button", { name: "Help", exact: true }).click();
    await expect
        .poll(() =>
            application.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()
                    .filter(
                        window =>
                            window.getTitle() === "Nova Imagery User Manual"
                    )
                    .map(window => window.isMinimized())
            )
        )
        .toEqual([false]);
    await manual.close();

    const reopened = application.waitForEvent("window");

    await helpGroup.getByRole("button", { name: "Help", exact: true }).click();

    await expect(
        (await reopened).getByRole("heading", {
            name: "Getting started",
            exact: true
        })
    ).toBeVisible();
});
