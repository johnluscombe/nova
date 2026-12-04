import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile } from "../support/helpers";
import path from "node:path";

const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("video tools support sampling, zoom, non-destructive transforms/history, adjustments and frame capture", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);

    await chooseFile(
        application,
        path.resolve("examples/data/video/moving-chart.mp4")
    );
    await page.getByRole("button", { name: "Add Image", exact: true }).click();

    const video = page.getByLabel("Video moving-chart.mp4", { exact: true });

    await expect(video).toBeVisible();

    await expect
        .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
        .toBeGreaterThanOrEqual(2);
    await page.getByRole("tab", { name: "Video", exact: true }).click();

    const article = page.getByRole("article", {
        name: "moving-chart.mp4",
        exact: true
    });

    await page.getByRole("button", { name: "Eyedropper", exact: true }).click();

    const stage = article.locator(".video-stage");

    await stage.hover();

    await expect(article.locator(".video-color")).toContainText("RGBA");

    await stage.click();

    await expect(article.locator(".video-color")).toContainText("Color pinned");

    await page.getByRole("button", { name: "Zoom In", exact: true }).click();

    await expect(stage).toHaveAttribute("data-zoom", "1.25");

    await page.getByRole("button", { name: "Fit", exact: true }).click();

    await expect(stage).toHaveAttribute("data-zoom", "1");

    await page.getByRole("button", { name: "Rotate", exact: true }).click();
    await page
        .getByRole("menuitem", { name: "Rotate Right", exact: true })
        .click();

    await expect(video).toHaveCSS("transform", /matrix\(0, 1, -1, 0,/);

    await page.keyboard.press(`${modifier}+z`);

    await expect(video).toHaveCSS("transform", /matrix\(1, 0, 0, 1,/);

    await page.keyboard.press(`${modifier}+Shift+z`);

    await expect(video).toHaveCSS("transform", /matrix\(0, 1, -1, 0,/);

    await page.getByRole("button", { name: "Adjust", exact: true }).click();

    const dialog = page.getByRole("dialog");

    await dialog
        .getByRole("slider", { name: "Video saturation", exact: true })
        .focus();
    await page.keyboard.press("Home");
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(video).toHaveCSS("filter", /saturate\(0\)/);

    await page
        .getByRole("button", { name: "Capture Frame", exact: true })
        .click();

    const frame = page.getByRole("img", {
        name: /^moving-chart-frame-.*s\.png$/
    });

    await expect(frame).toBeVisible();

    await expect
        .poll(() =>
            frame.evaluate((img: HTMLImageElement) => [
                img.naturalWidth,
                img.naturalHeight
            ])
        )
        .toEqual([90, 160]);
    await page.getByRole("tab", { name: "Image", exact: true }).click();

    await expect(
        page.getByRole("button", { name: "Draw", exact: true })
    ).toBeEnabled();
    await expect(page.getByRole("article")).toHaveCount(2);

    await page.getByRole("tab", { name: "Home", exact: true }).click();
    // Save the captured frame and edits before reopening the workspace.
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect(page.getByRole("article")).toHaveCount(0);
    await chooseFile(application, workspace);
    await page.getByRole("button", { name: "Open", exact: true }).click();

    await expect(video).toBeVisible();
    await expect(video).toHaveCSS("filter", /saturate\(0\)/);
    await expect(video).toHaveCSS("transform", /matrix\(0, 1, -1, 0,/);
});
