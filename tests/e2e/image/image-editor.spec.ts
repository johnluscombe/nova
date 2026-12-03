import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";

test("ordinary images offer color sampling and persistent vector-preserving transforms", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);

    const source = path.join(profile, "editor.svg");

    await writeFile(
        source,
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#ff0080"/></svg>'
    );
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");
    await page.getByRole("tab", { name: "Image", exact: true }).click();

    await expect(
        page.getByRole("button", { name: "Axes", exact: true })
    ).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Slice", exact: true })
    ).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Statistics", exact: true })
    ).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Color Scale", exact: true })
    ).toHaveCount(0);

    for (const name of ["Attach Metadata", "Polygon", "Clear Region"]) {
        await expect(
            page.getByRole("button", { name, exact: true })
        ).toHaveCount(0);
    }

    for (const [group, buttons] of [
        ["History", ["Undo", "Redo"]],
        ["Transform", ["Crop", "Resize", "Rotate", "Flip"]],
        ["Tools", ["Draw", "Erase", "Adjust"]]
    ] as const) {
        for (const name of buttons) {
            await expect(
                page
                    .getByRole("group", { name: group, exact: true })
                    .getByRole("button", { name, exact: true })
            ).toBeVisible();
        }
    }

    await expect(
        page.getByRole("group", { name: "Edit", exact: true })
    ).toHaveCount(0);

    await clickRibbon(page, "Eyedropper");

    const viewport = page.locator(".slice-viewport").first();
    const hoverBounds = (await viewport.boundingBox())!;

    await page.mouse.move(
        hoverBounds.x + hoverBounds.width / 2 - 2,
        hoverBounds.y + hoverBounds.height / 2
    );
    await page.mouse.move(
        hoverBounds.x + hoverBounds.width / 2,
        hoverBounds.y + hoverBounds.height / 2
    );

    await expect(page.locator(".eyedropper-color")).toContainText("#FF0080");

    await viewport.click();

    await expect(page.getByRole("status")).toContainText("Color pinned");

    await clickRibbon(page, "Rotate Right");

    const rotated = page.getByRole("img", {
        name: "editor.svg",
        exact: true
    });

    await expect(rotated).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);

    await expect
        .poll(() =>
            rotated.evaluate((img: HTMLImageElement) => [
                img.naturalWidth,
                img.naturalHeight
            ])
        )
        .toEqual([80, 120]);
    await clickRibbon(page, "Flip Horizontal");

    await expect(
        page.getByRole("img", {
            name: "editor.svg",
            exact: true
        })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    expect(await readFile(source, "utf8")).toContain('width="120" height="80"');
});

test("PNG edits rotate original pixels and sample RGB colors", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);
    const source = path.join(profile, "pixels.png");
    const png = await application.evaluate(({ nativeImage }) =>
        nativeImage
            .createFromBitmap(
                Buffer.from([
                    0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255,
                    255, 255, 0, 0, 0, 255, 128, 0, 255, 255
                ]),
                { width: 3, height: 2 }
            )
            .toPNG()
            .toString("base64")
    );

    await writeFile(source, Buffer.from(png, "base64"));
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");
    await clickRibbon(page, "Rotate Right");

    const rotated = page.getByRole("img", {
        name: "pixels.png",
        exact: true
    });

    await expect(rotated).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);

    await expect
        .poll(() =>
            rotated.evaluate((img: HTMLImageElement) => {
                const canvas = document.createElement("canvas");
                canvas.width = 2;
                canvas.height = 3;
                const context = canvas.getContext("2d")!;
                context.drawImage(img, 0, 0);
                return [...context.getImageData(0, 0, 2, 3).data];
            })
        )
        .toEqual([
            255, 255, 255, 255, 255, 0, 0, 255, 0, 0, 0, 255, 0, 255, 0, 255,
            255, 0, 128, 255, 0, 0, 255, 255
        ]);

    await expect(
        page.getByRole("button", { name: "Statistics", exact: true })
    ).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: "Color Scale", exact: true })
    ).toHaveCount(0);

    for (const name of ["Attach Metadata", "Polygon", "Clear Region"]) {
        await expect(
            page.getByRole("button", { name, exact: true })
        ).toHaveCount(0);
    }

    await clickRibbon(page, "Eyedropper");

    const bounds = (await rotated.boundingBox())!;

    await page.mouse.move(
        bounds.x + bounds.width * 0.75,
        bounds.y + bounds.height / 6
    );

    await expect(page.locator(".eyedropper-color")).toContainText("#FF0000");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(rotated).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
});
