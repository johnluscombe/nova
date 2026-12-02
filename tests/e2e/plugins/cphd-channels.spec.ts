import { test, expect } from "../support/fixtures";
import { createScenario, chooseFile, clickRibbon } from "../support/helpers";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const execute = promisify(execFile);
const configured = path.join(
    homedir(),
    ".nova",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python3"
);
const python =
    process.env.NOVA_TEST_PYTHON ??
    (existsSync(configured) ? configured : "python3");

for (const compressed of [false, true]) {
    test(`${compressed ? "Compressed" : "Uncompressed"} CPHD channel choices update metadata and source values and survive scenario restoration`, async ({
        application,
        profile
    }) => {
        test.setTimeout(90000);

        try {
            await execute(python, ["-c", "import sarpy,numpy"]);
        } catch {
            test.skip(true, "Requires the scientific Python dependencies.");
        }

        // Different grids and values expose accidental reuse of the first channel.
        const source = path.join(profile, "channels.cphd");
        await execute(python, [
            "-c",
            `import runpy,sys,pathlib,numpy as np
fixture=runpy.run_path(sys.argv[1])
fixture['CphdReaderTests'].${compressed ? "compressed_fixture" : "fixture"}(pathlib.Path(sys.argv[2]),[np.full((8,12),3+4j,dtype='complex64'),np.full((6,10),30+40j,dtype='complex64')])`,
            path.resolve("tests/unit/python/cphd-reader.test.py"),
            source
        ]);

        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");

        const widget = page.getByRole("article", {
            name: "channels.cphd",
            exact: true
        });
        await expect(
            widget.getByRole("img", { name: "channels.cphd", exact: true })
        ).toBeVisible({ timeout: 30000 });
        await clickRibbon(page, "Metadata");

        const metadata = widget.getByRole("complementary", {
            name: "Image metadata",
            exact: true
        });
        const selector = metadata.getByRole("combobox", {
            name: "CPHD channel",
            exact: true
        });
        await expect(selector).toHaveValue("channel-1");
        await selector.click();
        await page
            .getByRole("option", { name: "channel-2", exact: true })
            .click();
        await expect(selector).toHaveValue("channel-2");
        await expect(widget).toContainText("10 × 6");

        await clickRibbon(page, "Statistics");
        const statistics = widget.getByRole("region", {
            name: "Image statistics",
            exact: true
        });
        await expect(
            statistics.getByText("50", { exact: true }).first()
        ).toBeVisible({ timeout: 30000 });

        // Persist channel two, then reopen the original container through the scenario.
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(
            widget.getByRole("img", { name: "channels.cphd", exact: true })
        ).toBeVisible({ timeout: 30000 });
        await clickRibbon(page, "Metadata");
        await expect(selector).toHaveValue("channel-2");
        await expect(widget).toContainText("10 × 6");

        await selector.click();
        await page
            .getByRole("option", { name: "channel-1", exact: true })
            .click();
        await expect(widget).toContainText("12 × 8");
        await clickRibbon(page, "Statistics");
        await expect(
            statistics.getByText("5", { exact: true }).first()
        ).toBeVisible({ timeout: 30000 });
    });
}

for (const version of ["0.3.0", "1.0.0", "1.0.1", "1.1.0"]) {
    test(`CPHD ${version} example opens with version-specific metadata`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        await createScenario(application, page, profile);

        // Exercise the committed versioned example through discovery and decoding.
        const name = `synthetic-v${version}.cphd`;
        await chooseFile(
            application,
            path.resolve(
                "node_modules/@nova/nga-imagery-reader/examples/data/cphd",
                name
            )
        );
        await clickRibbon(page, "Add Image");
        const widget = page.getByRole("article", { name, exact: true });
        await expect(
            widget.getByRole("img", { name, exact: true })
        ).toBeVisible({ timeout: 30000 });
        await expect(widget).toContainText("128 × 96");
        await clickRibbon(page, "Metadata");

        const metadata = widget.getByRole("complementary", {
            name: "Image metadata",
            exact: true
        });
        await expect(metadata).toContainText("CPHD version");
        await expect(
            metadata.getByText(version, { exact: true })
        ).toBeVisible();
        await expect(
            metadata.getByText("Synthetic", { exact: true })
        ).toBeVisible();
        await expect(
            metadata.getByText(version === "0.3.0" ? "RE32F_IM32F" : "CF8", {
                exact: true
            })
        ).toBeVisible();

        // Modern examples share two channel grids; the legacy fixture is single-channel.
        if (version !== "0.3.0") {
            const selector = metadata.getByRole("combobox", {
                name: "CPHD channel",
                exact: true
            });
            await selector.click();
            await page
                .getByRole("option", { name: "channel-2", exact: true })
                .click();
            await expect(widget).toContainText("160 × 64");
        }
    });
}

for (const domain of ["FX", "TOA"]) {
    for (const collection of ["MONOSTATIC", "BISTATIC"]) {
        test(`CPHD ${domain} ${collection} example reports its interpretation and switches channels`, async ({
            application,
            profile
        }) => {
            const page = await application.firstWindow();
            await createScenario(application, page, profile);

            const name = `synthetic-${domain.toLowerCase()}-${collection.toLowerCase()}.cphd`;
            await chooseFile(
                application,
                path.resolve(
                    "node_modules/@nova/nga-imagery-reader/examples/data/cphd",
                    name
                )
            );
            await clickRibbon(page, "Add Image");
            const widget = page.getByRole("article", { name, exact: true });
            await expect(
                widget.getByRole("img", { name, exact: true })
            ).toBeVisible({ timeout: 30000 });
            await expect(widget).toContainText("128 × 96");
            await clickRibbon(page, "Metadata");

            const coordinateLabel =
                domain === "FX"
                    ? "Frequency (GHz)"
                    : "Relative arrival time (µs)";
            await clickRibbon(page, "Axes");
            await expect(
                widget.getByRole("img", {
                    name: `X axis: ${coordinateLabel}`,
                    exact: true
                })
            ).toBeVisible();
            await clickRibbon(page, "Pixel Values");
            const viewport = (await widget
                .locator(".slice-viewport")
                .boundingBox())!;
            await page.mouse.move(
                viewport.x + viewport.width / 2,
                viewport.y + viewport.height / 2
            );
            await expect(widget.getByRole("status")).toContainText(
                domain === "FX" ? "Frequency:" : "Relative arrival time:"
            );
            await expect(widget.getByRole("status")).toContainText(
                domain === "FX" ? "GHz" : "µs"
            );
            await page.mouse.move(5, 5);
            await clickRibbon(page, "Slice");
            const selectorButton = widget.getByRole("button", {
                name: `Horizontal slice selector for ${name}`,
                exact: true
            });
            await selectorButton.focus();
            await selectorButton.press("Enter");
            await expect(
                page.getByRole("img", {
                    name: `Source amplitude by ${coordinateLabel}`,
                    exact: true
                })
            ).toBeVisible();
            // Activate the source again to inspect and change its channel.
            await widget.locator(".widget-titlebar").click();

            // Confirm the decoder's actual metadata, then exercise the alternate grid.
            const metadata = widget.getByRole("complementary", {
                name: "Image metadata",
                exact: true
            });
            await expect(
                metadata.getByText(domain, { exact: true })
            ).toBeVisible();
            await expect(
                metadata.getByText(collection, { exact: true })
            ).toBeVisible();
            const selector = metadata.getByRole("combobox", {
                name: "CPHD channel",
                exact: true
            });
            await selector.click();
            await page
                .getByRole("option", { name: "channel-2", exact: true })
                .click();
            await expect(widget).toContainText("160 × 64");
            await expect(
                metadata.getByText(domain, { exact: true })
            ).toBeVisible();
            await expect(
                metadata.getByText(collection, { exact: true })
            ).toBeVisible();
        });
    }
}

test("axis menus update existing slices and persist independent coordinate selections", async ({
    application,
    profile
}) => {
    test.setTimeout(90000);
    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);
    const name = "synthetic-toa-bistatic.cphd";
    await chooseFile(
        application,
        path.resolve(
            "node_modules/@nova/nga-imagery-reader/examples/data/cphd",
            name
        )
    );
    await clickRibbon(page, "Add Image");
    const source = page.getByRole("article", { name, exact: true });
    await expect(source.getByRole("img", { name, exact: true })).toBeVisible({
        timeout: 30000
    });
    await clickRibbon(page, "Axes");
    const yButton = source.getByRole("button", {
        name: "Choose Y axis coordinates",
        exact: true
    });
    const xButton = source.getByRole("button", {
        name: "Choose X axis coordinates",
        exact: true
    });

    // Coordinate definitions stay explicit, including the bistatic reference point.
    await yButton.click();
    await expect(
        page.getByRole("menuitemradio", {
            name: "Bistatic angle at SRP (degree)",
            exact: true
        })
    ).toBeVisible();
    await page.locator(".q-menu").evaluate(async element => {
        await Promise.all(
            element
                .getAnimations({ subtree: true })
                .map(animation => animation.finished.catch(() => {}))
        );
    });
    await page.screenshot({ path: test.info().outputPath("axis-menu.png") });
    await page
        .getByRole("menuitemradio", {
            name: "Transmitter elevation at SRP (degree)",
            exact: true
        })
        .click();
    await expect(
        source.getByRole("img", {
            name: "Y axis: Transmitter elevation at SRP (degree)",
            exact: true
        })
    ).toBeVisible();
    // Compact ticks leave space for the title even for fractional viewing angles.
    const titleBounds = (await yButton.boundingBox())!;
    for (const tick of await source.locator(".axis-y g text").all()) {
        const bounds = (await tick.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(
            titleBounds.x + titleBounds.width + 2
        );
        expect(await tick.textContent()).toMatch(
            /^\s*-?\d+(?:\.\d{1,3})?(?:e[+-]?\d+)?\s*$/
        );
    }
    await page.screenshot({ path: test.info().outputPath("axis-labels.png") });
    await clickRibbon(page, "Slice");
    const vertical = source.getByRole("button", {
        name: `Vertical slice selector for ${name}`,
        exact: true
    });
    await vertical.focus();
    await vertical.press("Enter");
    const graph = page.getByRole("article").filter({
        has: page.getByRole("img", {
            name: "Source amplitude by Transmitter elevation at SRP (degree)",
            exact: true
        })
    });
    await expect(graph).toBeVisible();
    await source.locator(".widget-titlebar").click();

    // Reuse raw slice indices when changing the graph's coordinate representation.
    await yButton.click();
    await page
        .getByRole("menuitemradio", {
            name: "Vector index (pixel)",
            exact: true
        })
        .click();
    await expect(
        page.getByRole("img", {
            name: "Source amplitude by Vector index (pixel)",
            exact: true
        })
    ).toBeVisible();
    await yButton.click();
    await page
        .getByRole("menuitemradio", {
            name: "Receiver path distance (m)",
            exact: true
        })
        .click();
    await expect(
        page.getByRole("img", {
            name: "Source amplitude by Receiver path distance (m)",
            exact: true
        })
    ).toBeVisible();
    await xButton.click();
    await page
        .getByRole("menuitemradio", {
            name: "Sample index (pixel)",
            exact: true
        })
        .click();

    // Source-channel changes recreate coordinate tables while retaining available choices.
    await clickRibbon(page, "Metadata");
    await source
        .getByRole("combobox", { name: "CPHD channel", exact: true })
        .click();
    await page.getByRole("option", { name: "channel-2", exact: true }).click();
    await expect(source).toContainText("160 × 64");
    await expect(
        source.getByRole("img", {
            name: "Y axis: Receiver path distance (m)",
            exact: true
        })
    ).toBeVisible();

    // Persist only stable choice identifiers; the decoder recreates coordinate tables.
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(source.getByRole("img", { name, exact: true })).toBeVisible({
        timeout: 30000
    });
    await clickRibbon(page, "Axes");
    await expect(
        source.getByRole("img", {
            name: "Y axis: Receiver path distance (m)",
            exact: true
        })
    ).toBeVisible();
    await expect(
        source.getByRole("img", {
            name: "X axis: Sample index (pixel)",
            exact: true
        })
    ).toBeVisible();
});
