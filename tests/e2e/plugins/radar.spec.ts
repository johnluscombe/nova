import { clickRibbon, createWorkspace, chooseFile } from "../support/helpers";
import { test, expect } from "../support/fixtures";
import { homedir } from "node:os";
import { existsSync, readdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const configured = path.join(
    homedir(),
    ".nova",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python3"
);
const python =
    process.env.NOVA_TEST_PYTHON ??
    (existsSync(configured) ? configured : "python3");
const execute = promisify(execFile);

test("ENVI paired ZIP imports retain named bands, source values and saved selection", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import rasterio, numpy"]);
    } catch {
        test.skip(true, "ENVI integration requires Python with Rasterio.");
    }

    const archive = path.join(profile, "envi.zip");

    await execute(python, [
        "-B",
        "-c",
        `import pathlib,runpy,sys,zipfile
root=pathlib.Path(sys.argv[2])
module=runpy.run_path(sys.argv[1],run_name='fixture')
file=root/'cube.dat'
module['fixture'](file,'bip','>',32)
with zipfile.ZipFile(root/'envi.zip','w') as archive:
 archive.write(file,file.name)
 archive.write(file.with_suffix('.hdr'),'cube.hdr')
file.unlink()
file.with_suffix('.hdr').unlink()`,
        path.resolve("tests/unit/python/envi-reader.test.py"),
        profile
    ]);

    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);

    await chooseFile(application, archive);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("article", { name: "cube.hdr", exact: true });

    await expect(image.getByRole("img")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);

    await clickRibbon(page, "Metadata");

    await expect(image).toContainText("ENVI");

    const band = image.getByRole("combobox", { name: "ENVI band" });

    await band.click();
    await page
        .getByRole("option", {
            name: "Near infrared (850 Nanometers) (2)",
            exact: true
        })
        .click();

    await expect(band).toHaveValue("Near infrared (850 Nanometers) (2)");

    const imports = path.join(profile, "imports");
    const imported = path.join(imports, readdirSync(imports)[0]!, "cube.hdr");

    expect(
        await page.evaluate(
            file =>
                window.images!.pixel(file, "nova.raster", 2, 3, undefined, 2),
            imported
        )
    ).toMatchObject({ value: 40 });
    expect(
        await page.evaluate(
            file =>
                window.images!.pixel(file, "nova.raster", 0, 0, undefined, 1),
            imported
        )
    ).toMatchObject({ value: null });

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(image.getByRole("img")).toBeVisible();

    await clickRibbon(page, "Metadata");

    await expect(
        image.getByRole("combobox", { name: "ENVI band" })
    ).toHaveValue("Near infrared (850 Nanometers) (2)");

    const output = path.join(profile, "envi-display.png");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);
    await clickRibbon(page, "Save");

    await expect.poll(() => existsSync(output)).toBe(true);
});

test("GeoTIFF band selection preserves source values, NoData, coordinates and workspace restoration", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import rasterio, numpy"]);
    } catch {
        test.skip(true, "GeoTIFF integration requires Python with Rasterio.");
    }

    const file = path.join(profile, "terrain.tif");

    await execute(python, [
        "-c",
        `import sys, numpy as np, rasterio
from rasterio.transform import from_origin
values=np.arange(1,33,dtype='float32').reshape(4,8)
values[0,0]=-9999
with rasterio.open(sys.argv[1],'w',driver='GTiff',width=8,height=4,count=2,dtype='float32',crs='EPSG:4326',transform=from_origin(-120,40,.01,.02),nodata=-9999) as data:
 data.write(values,1)
 data.write(np.where(values==-9999,-9999,values*10),2)
 data.set_band_description(2,'Elevation')`,
        file
    ]);

    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);

    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const image = page.getByRole("article", {
        name: "terrain.tif",
        exact: true
    });

    await expect(image.getByRole("img")).toBeVisible();

    await clickRibbon(page, "Metadata");

    await expect(image).toContainText("GeoTIFF");
    await expect(image).toContainText("EPSG:4326");
    await expect(image).toContainText("Geographic");
    await expect(image).toContainText(
        "None stored (full-resolution data only)"
    );

    const definition = image
        .locator("details")
        .filter({ hasText: "View full WKT definition" });

    await expect(definition.locator("pre")).not.toBeVisible();

    await definition
        .getByText("View full WKT definition", { exact: true })
        .click();

    await expect(definition.locator("pre")).toBeVisible();
    await expect(definition.locator("pre")).toContainText("GEOGCS[");

    await definition
        .getByText("View full WKT definition", { exact: true })
        .click();
    await clickRibbon(page, "Axes");

    await expect(
        image.getByRole("img", {
            name: "X axis: Longitude (degree)",
            exact: true
        })
    ).toBeVisible();

    const band = image.getByRole("combobox", { name: "GeoTIFF band" });

    await band.click();
    await page.getByRole("option", { name: "2", exact: true }).click();

    await expect(image).toContainText("Elevation");
    expect(
        await page.evaluate(
            filePath =>
                window.images!.pixel(
                    filePath,
                    "nova.raster",
                    2,
                    3,
                    undefined,
                    2
                ),
            file
        )
    ).toMatchObject({ value: 200 });
    expect(
        await page.evaluate(
            filePath =>
                window.images!.pixel(
                    filePath,
                    "nova.raster",
                    0,
                    0,
                    undefined,
                    2
                ),
            file
        )
    ).toMatchObject({ value: null });

    const slice = await page.evaluate(
        filePath =>
            window.images!.slice(
                filePath,
                "nova.raster",
                "horizontal",
                2,
                undefined,
                2
            ),
        file
    );

    expect(slice.points[3]?.value).toBe(200);

    await clickRibbon(page, "Statistics");

    await expect(
        image.getByRole("region", { name: "Image statistics" })
    ).toContainText("317");

    // Reopen from disk to verify persistence beyond the current widget state.
    await clickRibbon(page, "Close");
    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(
        image.getByRole("img", { name: "terrain.tif", exact: true })
    ).toBeVisible();

    await clickRibbon(page, "Metadata");

    await expect(image).toContainText("Elevation");
    await expect(
        image.getByRole("combobox", { name: "GeoTIFF band" })
    ).toHaveValue("2");

    const selected = await page.evaluate(
        filePath =>
            window.images!.colorScale(
                filePath,
                "nova.raster",
                { minimum: 0, maximum: 320, colors: ["#000000", "#ffffff"] },
                undefined,
                2
            ),
        file
    );

    expect(selected.rasterBand).toBe(2);

    const crop = await page.evaluate(
        filePath =>
            window.images!.crop(
                filePath,
                "nova.raster",
                {
                    left: 1,
                    top: 1,
                    width: 3,
                    height: 2,
                    sourceWidth: 8,
                    sourceHeight: 4
                },
                2
            ),
        file
    );

    expect(crop.rasterBand).toBe(2);
    expect(crop.rasterBandCount).toBe(2);
    expect(crop.axes?.column.origin).toBeCloseTo(-119.985);
    expect(crop.axes?.row.origin).toBeCloseTo(39.97);

    const output = path.join(profile, "band-export.png");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);
    await page.evaluate(
        filePath =>
            window.images!.save(filePath, {
                pluginId: "nova.raster",
                sourceValues: true,
                rasterBand: 2,
                colorScale: {
                    minimum: 0,
                    maximum: 320,
                    colors: ["#000000", "#ffffff"]
                }
            }),
        file
    );

    const exported = await execute(python, [
        "-c",
        "from PIL import Image; import sys; print(Image.open(sys.argv[1]).getpixel((3,2))[0])",
        output
    ]);

    expect(Number(exported.stdout.trim())).toBeGreaterThan(100);
});

test("Raster TIFF preserves source values, colors, and workspace restoration", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import PIL, numpy"]);
    } catch {
        test.skip(
            true,
            "TIFF integration requires Python with Pillow and NumPy installed."
        );
    }

    const mono = path.join(profile, "intensity.tif");
    const color = path.join(profile, "color.tiff");

    await execute(python, [
        "-c",
        `import sys, numpy as np
from PIL import Image
Image.fromarray(np.arange(32,dtype='uint16').reshape(4,8) * 1000).save(sys.argv[1],compression='tiff_lzw')
Image.new('RGB',(8,4),(255,0,0)).save(sys.argv[2])`,
        mono,
        color
    ]);

    const page = await application.firstWindow();
    const workspace = await createWorkspace(application, page, profile);

    await chooseFile(application, mono);
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "intensity.tif",
        exact: true
    });

    await expect(
        source.getByRole("img", { name: "intensity.tif", exact: true })
    ).toBeVisible();
    await expect(
        page.getByRole("tab", { name: "Image", exact: true })
    ).toBeVisible();
    await expect(
        page.getByRole("tab", { name: "Image", exact: true })
    ).toHaveCount(1);
    await expect(source).toContainText("Raster images");

    await clickRibbon(page, "Metadata");

    await expect(
        source.getByRole("complementary", { name: "Image metadata" })
    ).toContainText("TIFF");

    await clickRibbon(page, "Pixel Values");

    const bounds = (await source.locator(".slice-viewport").boundingBox())!;
    const scale = Math.min(bounds.width / 8, bounds.height / 4);

    await page.mouse.move(
        bounds.x + (bounds.width - 8 * scale) / 2 + 3.5 * scale,
        bounds.y + (bounds.height - 4 * scale) / 2 + 2.5 * scale
    );

    await expect(source.getByRole("status")).toContainText(
        "Source intensity: 19000"
    );

    await clickRibbon(page, "Color Scale");

    const colorDialog = page.getByRole("dialog");

    await expect(colorDialog).toContainText("Limits use source data values");

    await colorDialog.getByLabel("Minimum", { exact: true }).fill("0");
    await colorDialog.getByLabel("Maximum", { exact: true }).fill("31000");
    await colorDialog
        .getByLabel("Choose minimum color", { exact: true })
        .fill("#0000ff");
    await colorDialog
        .getByLabel("Choose maximum color", { exact: true })
        .fill("#ff0000");
    await colorDialog
        .getByRole("button", { name: "Apply", exact: true })
        .click();

    await expect(source.getByRole("img")).toBeVisible();

    const exported = path.join(profile, "tiff-export.png");

    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, exported);
    await clickRibbon(page, "Save");

    await expect.poll(() => existsSync(exported)).toBe(true);
    expect(
        await application.evaluate(
            ({ nativeImage }, filePath) => [
                ...nativeImage
                    .createFromPath(filePath)
                    .toBitmap()
                    .subarray(0, 4)
            ],
            exported
        )
    ).toEqual([255, 0, 0, 255]);

    await chooseFile(application, color);
    await clickRibbon(page, "Add Image");

    const colorImage = page
        .getByRole("article", { name: "color.tiff", exact: true })
        .getByRole("img", { name: "color.tiff", exact: true });

    await expect(colorImage).toBeVisible();
    expect(
        await colorImage.evaluate(async node => {
            const image = node as HTMLImageElement;

            await image.decode();

            const canvas = document.createElement("canvas");

            canvas.width = canvas.height = 1;

            const context = canvas.getContext("2d")!;

            context.drawImage(image, 0, 0, 1, 1);

            return [...context.getImageData(0, 0, 1, 1).data];
        })
    ).toEqual([255, 0, 0, 255]);

    await clickRibbon(page, "Close");

    await expect(
        page.getByRole("button", { name: "Add Image", exact: true })
    ).toBeDisabled();

    await chooseFile(application, workspace);
    await clickRibbon(page, "Open");

    await expect(colorImage).toBeVisible();
    await expect(
        source.getByRole("img", { name: "intensity.tif", exact: true })
    ).toBeVisible();
    await expect(source).toContainText("Raster images");
    await expect(
        page.getByRole("tab", { name: "Image", exact: true })
    ).toHaveCount(1);
});
