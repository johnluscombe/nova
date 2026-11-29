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
        await chooseFile(application, path.resolve("examples/data/cphd", name));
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
