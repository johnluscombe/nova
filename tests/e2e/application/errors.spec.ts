import { test, expect } from "../support/fixtures";
import { collectCoverage } from "../support/coverage";

test("startup reports plugin discovery and session restoration errors", async ({
    application
}) => {
    const page = await application.firstWindow();

    await expect(
        page.getByRole("button", { name: "New", exact: true })
    ).toBeEnabled();

    const traceback =
        'Session unavailable\nTraceback (most recent call last):\n  File "reader.py", line 42, in read\n    raise ValueError("invalid image")\nValueError: invalid image';
    await application.evaluate(({ BrowserWindow }, message) => {
        const ipc = BrowserWindow.getAllWindows()[0]!.webContents.ipc;

        for (const channel of ["image:plugins", "workspace:restore-last"]) {
            ipc.removeHandler(channel);
            ipc.handle(channel, () => {
                throw new Error(message);
            });
        }
    }, traceback);
    await collectCoverage(application);
    await page.reload();

    await expect(page.getByRole("alert")).toContainText("Session unavailable");
    const message = page.getByRole("alert").locator(".notification-message");
    await expect(message).toHaveClass(/is-traceback/);
    expect(await message.textContent()).toContain(traceback);
    const layout = await message.evaluate(element => {
        const style = getComputedStyle(element);
        const popup = element
            .closest(".workspace-info")!
            .getBoundingClientRect();
        const workspace = element
            .closest(".workspace-content")!
            .getBoundingClientRect();
        return {
            alignment: style.textAlign,
            whitespace: style.whiteSpace,
            font: style.fontFamily,
            offset:
                popup.x + popup.width / 2 - (workspace.x + workspace.width / 2)
        };
    });
    expect(layout.alignment).toBe("left");
    expect(layout.whitespace).toBe("pre-wrap");
    expect(layout.font).toContain("monospace");
    expect(Math.abs(layout.offset)).toBeLessThan(1);
    await page
        .getByRole("button", { name: "Dismiss error", exact: true })
        .click();
    await expect(page.getByRole("alert")).toHaveCount(0);

    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeDisabled();
});

test("unknown routes redirect to the workspace", async ({ application }) => {
    const page = await application.firstWindow();

    await expect(
        page.getByRole("button", { name: "New", exact: true })
    ).toBeEnabled();

    await page.evaluate(() => {
        window.location.hash = "/missing-route";
    });

    await expect(
        page.getByRole("button", { name: "New", exact: true })
    ).toBeVisible();

    await expect
        .poll(() => page.evaluate(() => window.location.hash))
        .toBe("#/");
});
