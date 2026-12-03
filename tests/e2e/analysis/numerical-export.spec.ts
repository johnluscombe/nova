import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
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

test("numerical export preserves source values in NPZ and selected polygon coordinates in CSV", async ({
    application,
    profile
}) => {
    test.setTimeout(90_000);

    const expectSource = expect.configure({ timeout: 30_000 });

    try {
        await execute(python, ["-c", "import sarpy,numpy"]);
    } catch {
        test.skip(
            true,
            "Numerical source export requires the Python image dependencies."
        );
    }

    const source = path.join(profile, "values.nitf");

    await execute(python, [
        "-c",
        `import runpy,pathlib,sys,numpy as np
fixture=runpy.run_path(sys.argv[1])
fixture['SicdPreviewTests']().fixture(pathlib.Path(sys.argv[2]),(np.arange(64,dtype='float32').reshape(8,8)/10+2j).astype('complex64'))`,
        path.resolve(
            "node_modules/@nova/nga-imagery-reader/tests/python/sicd-reader.test.py"
        ),
        source
    ]);

    const before = await readFile(source);
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "values.nitf",
        exact: true
    });

    await expectSource(
        widget.getByRole("img", { name: "values.nitf", exact: true })
    ).toBeVisible();
    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    await expectSource(
        widget.getByRole("img", { name: "values.nitf", exact: true })
    ).toBeVisible();

    // Export native samples and inspect the archive independently of the rendered preview.
    const npz = path.join(profile, "numbers.npz");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, npz);
    await clickRibbon(page, "Export Data");
    await page
        .getByRole("menuitem", { name: "Whole image…", exact: true })
        .click();
    await expectSource(
        page.getByText(`Numerical data exported to ${npz}`, { exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "OK", exact: true }).click();

    const result = await execute(python, [
        "-c",
        `import sys,numpy as np,json
with np.load(sys.argv[1],allow_pickle=False) as archive:
 print(json.dumps({'shape':list(archive['values'].shape),'dtype':str(archive['values'].dtype),'first':float(archive['values'][0,0]),'last':float(archive['values'][-1,-1]),'metadata':json.loads(archive['metadata'].item())}))`,
        npz
    ]);
    const values = JSON.parse(result.stdout);

    expect(values.shape).toEqual([8, 8]);
    expect(values.dtype).toBe("float64");
    expect(values.first).toBe(0);
    expect(values.last).toBeCloseTo(6.3, 6);
    expect(values.metadata.scaling).toBe("real");
    expect(values.metadata.sampled).toBe(false);

    // Use a bounded region to verify that CSV rows retain original source coordinates.
    await clickRibbon(page, "Polygon");

    const viewport = widget.locator(".slice-viewport");
    const bounds = (await viewport.boundingBox())!;
    const scale = Math.min(bounds.width / 8, bounds.height / 8);
    const x = bounds.x + (bounds.width - 8 * scale) / 2,
        y = bounds.y + (bounds.height - 8 * scale) / 2;

    for (const [column, row] of [
        [1.1, 1.1],
        [3.9, 1.1],
        [3.9, 3.9],
        [1.1, 3.9]
    ]) {
        await page.mouse.click(x + column! * scale, y + row! * scale);
    }

    await viewport.press("Enter");

    const csv = path.join(profile, "polygon.csv");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, csv);
    await clickRibbon(page, "Export Data");
    await page
        .getByRole("menuitem", { name: "Selected polygon…", exact: true })
        .click();
    await expectSource(
        page.getByText(`Numerical data exported to ${csv}`, { exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "OK", exact: true }).click();

    const lines = (await readFile(csv, "utf8")).trim().split("\n");

    expect(lines[2]).toBe("row,column,value");

    const rows = lines.slice(3).map(line => line.split(",").map(Number));

    expect(rows).toHaveLength(9);
    expect(rows[0]!.slice(0, 2)).toEqual([1, 1]);
    expect(rows[0]![2]).toBeCloseTo(0.9, 6);
    expect(JSON.parse(lines[1]!.slice(2)).column_offset).toBe(1);
    expect((await readFile(source)).equals(before)).toBe(true);
});
