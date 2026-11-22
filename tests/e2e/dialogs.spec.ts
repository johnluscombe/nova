import { test, expect } from "./fixtures";
import { clickRibbon } from "./helpers";

test("dialogs leave the titlebar outside their backdrops and content", async ({
    application
}) => {
    const page = await application.firstWindow();

    for (const name of ["About", "Settings"]) {
        await clickRibbon(page, name);

        const dialog = page.getByRole("dialog", {
            name: name === "About" ? "About Nova" : name,
            exact: true
        });

        await expect(dialog).toBeVisible();
        await expect(page.locator(".q-dialog__backdrop:visible")).toHaveCSS(
            "top",
            "36px"
        );

        const titlebar = (await page.locator(".nova-titlebar").boundingBox())!;
        const backdrop = (await page
            .locator(".q-dialog__backdrop:visible")
            .boundingBox())!;
        const content = (await dialog.boundingBox())!;

        expect(backdrop.y).toBeGreaterThanOrEqual(titlebar.y + titlebar.height);
        expect(content.y).toBeGreaterThanOrEqual(titlebar.y + titlebar.height);
        expect(
            await page.evaluate(
                () =>
                    document
                        .elementFromPoint(100, 18)
                        ?.closest(".nova-titlebar") !== null
            )
        ).toBe(true);
        await dialog
            .getByRole("button", {
                name: name === "About" ? "Close" : "Cancel",
                exact: true
            })
            .click();
        await expect(dialog).not.toBeVisible();
    }
});
