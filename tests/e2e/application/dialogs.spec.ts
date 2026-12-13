import { test, expect } from "../support/fixtures";
import { clickRibbon } from "../support/helpers";

test("dialogs leave the titlebar outside their backdrops and content", async ({
    application
}) => {
    const page = await application.firstWindow();

    for (const name of ["About", "Settings"]) {
        await clickRibbon(page, name);

        const dialog = page.getByRole("dialog", {
            name: name === "About" ? "About Nova Imagery" : name,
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

test("short dialogs keep their title and actions fixed while the body scrolls", async ({
    application
}) => {
    const page = await application.firstWindow();

    await page.setViewportSize({ width: 1000, height: 480 });
    await clickRibbon(page, "Settings");

    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    const body = dialog.getByRole("tabpanel", { name: "General", exact: true });

    await expect
        .poll(() =>
            body.evaluate(
                element => element.scrollHeight > element.clientHeight
            )
        )
        .toBe(true);

    // Quasar's opening transform changes bounding boxes even when the body is
    // already scrollable. Wait for it to finish before comparing fixed sections.
    await expect(dialog).toBeVisible();
    await expect
        .poll(() =>
            dialog.evaluate(element =>
                element
                    .closest(".q-dialog")!
                    .getAnimations({ subtree: true })
                    .every(animation => animation.playState === "finished")
            )
        )
        .toBe(true);

    const header = dialog.locator(".q-card__section").first();
    const footer = dialog.locator(".q-card__actions");
    // Compare geometry before and after scrolling to catch accidental card-level scrolling.
    const headerBefore = await header.boundingBox();
    const footerBefore = await footer.boundingBox();

    await body.evaluate(element => {
        element.scrollTop = element.scrollHeight;
    });

    expect(await header.boundingBox()).toEqual(headerBefore);
    expect(await footer.boundingBox()).toEqual(footerBefore);
    expect(
        await dialog.evaluate(
            element => element.scrollHeight - element.clientHeight
        )
    ).toBeLessThanOrEqual(1);
    await expect(
        dialog.getByRole("button", { name: "Save", exact: true })
    ).toBeInViewport();

    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
});
