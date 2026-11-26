import { DatabaseSync } from "node:sqlite";
import { clickRibbon, selectRibbonFor } from "./helpers";
import { test, expect } from "./fixtures";
import { createScenario, chooseFile } from "./helpers";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const folder = path.resolve(
    "src-electron/electron-assets/plugins/scientific-imagery"
);
const manifest = JSON.parse(
    readFileSync(path.join(folder, "plugin.json"), "utf8")
);
const configured = String(
    manifest.parameters.python === "auto"
        ? path.join(
              homedir(),
              ".nova",
              process.platform === "win32"
                  ? "Scripts/python.exe"
                  : "bin/python3"
          )
        : manifest.parameters.python
).replace(/^~(?=[/\\])/, homedir());
const python =
    process.env.NOVA_TEST_PYTHON ??
    (existsSync(configured)
        ? configured
        : process.platform === "win32"
          ? "python"
          : "python3");
const execute = promisify(execFile);

for (const kind of ["RSLC", "GSLC", "GCOV"]) {
    test(`NISAR ${kind} layers preserve source values, exports and saved selection`, async ({
        application,
        profile
    }) => {
        try {
            await execute(python, ["-c", "import h5py, numpy, rasterio"]);
        } catch {
            test.skip(
                true,
                "NISAR integration requires Scientific Imagery's HDF5 dependencies."
            );
        }
        const file = path.join(
            profile,
            kind === "GSLC" ? "nisar.hdf5" : "nisar.h5"
        );
        const archive = path.join(profile, "nisar.zip");
        await execute(python, [
            "-B",
            "-c",
            `import pathlib,runpy,sys,zipfile
file=pathlib.Path(sys.argv[2])
runpy.run_path(sys.argv[1])['write_nisar'](file,sys.argv[3],half=sys.argv[3]=='RSLC',width=8,height=4)
if sys.argv[3]=='GSLC':
 with zipfile.ZipFile(sys.argv[4],'w') as archive: archive.write(file,file.name)
 file.unlink()`,
            path.resolve("examples/data/nisar/generate-nisar.py"),
            file,
            kind,
            archive
        ]);
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, kind === "GSLC" ? archive : file);
        await clickRibbon(page, "Add Image");
        const image = page.getByRole("article", {
            name: path.basename(file),
            exact: true
        });
        const preview = image.getByRole("img", {
            name: path.basename(file),
            exact: true
        });
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText(`NISAR ${kind}`);
        await clickRibbon(page, "Axes");
        await expect(
            image.getByRole("img", {
                name:
                    kind === "RSLC"
                        ? "Y axis: Zero-Doppler time (s)"
                        : "Y axis: Northing (m)",
                exact: true
            })
        ).toBeVisible();
        const selector = image.getByRole("combobox", { name: "NISAR layer" });
        await selector.click();
        await page
            .getByRole("option", {
                name:
                    kind === "GCOV"
                        ? "LSAR / B / HHHH (3)"
                        : "LSAR / B / HH (3)",
                exact: true
            })
            .click();
        await expect(image).toContainText(
            kind === "GCOV" ? "3 of 4" : "3 of 3"
        );
        await expect(preview).toBeVisible();
        const source =
            kind === "GSLC"
                ? path.join(
                      profile,
                      "imports",
                      readdirSync(path.join(profile, "imports"))[0]!,
                      path.basename(file)
                  )
                : file;
        const scaling = kind === "GCOV" ? undefined : ("real" as const);
        expect(
            await page.evaluate(
                ({ source, scaling }) =>
                    window.images!.pixel(source, "nova.sicd", 1, 3, scaling, 3),
                { source, scaling }
            )
        ).toMatchObject({ value: 20 });
        const slice = await page.evaluate(
            ({ source, scaling }) =>
                window.images!.slice(
                    source,
                    "nova.sicd",
                    "horizontal",
                    1,
                    scaling,
                    3
                ),
            { source, scaling }
        );
        expect(slice.points[3]?.value).toBe(20);
        if (kind !== "GCOV") {
            await clickRibbon(page, "Scaling");
            await page
                .getByRole("menuitemradio", { name: "Real", exact: true })
                .click();
            await expect(image).toContainText("Real component");
        }
        for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
            await selectRibbonFor(page, action);
            await expect(
                page.getByRole("button", { name: action, exact: true })
            ).toBeDisabled();
        }
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(
            image.getByRole("combobox", { name: "NISAR layer" })
        ).toHaveValue(
            kind === "GCOV" ? "LSAR / B / HHHH (3)" : "LSAR / B / HH (3)"
        );
        if (kind !== "GCOV") {
            await expect(image).toContainText("Real component");
        }
        const output = path.join(profile, "nisar-display.png");
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
    });
}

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
    const scenario = await createScenario(application, page, profile);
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
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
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

test.use({
    pluginFiles: {
        "raster/plugin.json": JSON.stringify({
            ...JSON.parse(
                readFileSync(
                    path.resolve(
                        "src-electron/electron-assets/plugins/raster/plugin.json"
                    ),
                    "utf8"
                )
            ),
            parameters: { ...manifest.parameters, python }
        }),
        "raster/backend/__init__.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/__init__.py"
            ),
            "utf8"
        ),
        "raster/backend/readers/__init__.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/readers/__init__.py"
            ),
            "utf8"
        ),
        "raster/backend/readers/tiff.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/readers/tiff.py"
            ),
            "utf8"
        ),
        "raster/backend/readers/geotiff.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/readers/geotiff.py"
            ),
            "utf8"
        ),
        "raster/backend/readers/envi.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/readers/envi.py"
            ),
            "utf8"
        ),
        "raster/backend/constants.py": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/backend/constants.py"
            ),
            "utf8"
        ),
        "raster/index.ts": readFileSync(
            path.resolve(
                "src-electron/electron-assets/plugins/raster/index.ts"
            ),
            "utf8"
        ),
        "scientific-imagery/plugin.json": JSON.stringify({
            ...manifest,
            parameters: { ...manifest.parameters, python }
        }),
        "scientific-imagery/index.ts": readFileSync(
            path.join(folder, "index.ts"),
            "utf8"
        ),
        // Mirror every Python worker module, including format-reader subpackages.
        ...Object.fromEntries(
            readdirSync(folder, { recursive: true, encoding: "utf8" })
                .filter(
                    file =>
                        file.endsWith(".py") ||
                        file.split(path.sep).join("/") ===
                            "backend/python-runtime.ts"
                )
                .map(file => [
                    `scientific-imagery/${file.split(path.sep).join("/")}`,
                    readFileSync(path.join(folder, file), "utf8")
                ])
        )
    }
});

for (const kind of ["GRD", "SLC"]) {
    test(`Sentinel-1 ${kind} SAFE products retain measurements, source values and saved selection`, async ({
        application,
        profile
    }) => {
        const product = path.join(profile, `demo-${kind}.SAFE`);
        try {
            await execute(python, ["-c", "import rasterio, numpy, lxml"]);
        } catch {
            test.skip(
                true,
                "Sentinel-1 integration requires the scientific Python dependencies."
            );
        }
        await execute(python, [
            "-c",
            "import runpy, sys; runpy.run_path(sys.argv[1])['write_safe'](sys.argv[2],sys.argv[3],8,4)",
            path.resolve("examples/data/sentinel1/generate-sentinel1.py"),
            product,
            kind
        ]);
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, product);
        await clickRibbon(page, "Add Image");
        const image = page.getByRole("article", {
            name: `demo-${kind}.SAFE`,
            exact: true
        });
        await expect(image.getByRole("img")).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText(`Sentinel-1 ${kind}`);
        await expect(image).toContainText("Uncalibrated source samples");
        const measurement = image.getByRole("combobox", {
            name: "Sentinel-1 measurement",
            exact: true
        });
        await measurement.click();
        await page
            .getByRole("option", {
                name: kind === "SLC" ? "IW2 / VV (2)" : "IW / VV (2)",
                exact: true
            })
            .click();
        await expect(image).toContainText("2 of 2");
        await expect(
            page.getByRole("button", { name: "Crop", exact: true })
        ).toBeDisabled();
        const file = path.join(product, "manifest.safe");
        const value = await page.evaluate(
            ({ file, kind }) =>
                window.images!.pixel(
                    file,
                    "nova.sicd",
                    1,
                    3,
                    kind === "SLC" ? "real" : undefined,
                    2
                ),
            { file, kind }
        );
        expect(value.value).toBe(24);
        if (kind === "SLC") {
            await clickRibbon(page, "Scaling");
            await page
                .getByRole("menuitemradio", {
                    name: "Phase (degrees)",
                    exact: true
                })
                .click();
            await expect(image).toContainText("Phase (degrees)");
            const first = await page.evaluate(
                file =>
                    window.images!.pixel(
                        file,
                        "nova.sicd",
                        1,
                        3,
                        "relative-power",
                        1
                    ),
                file
            );
            expect(first.value).toBeCloseTo(
                10 * Math.log10((12 * 12) / (31 * 31)),
                5
            );
        }
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(image.getByRole("img")).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText("2 of 2");
        if (kind === "SLC") {
            await expect(image).toContainText("Phase (degrees)");
        }
        const output = path.join(profile, `${kind}-export.png`);
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
    });
}

test("Sentinel-1 ZIP imports remain one annotated product and restore without the original archive", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import rasterio, numpy, lxml"]);
    } catch {
        test.skip(
            true,
            "Sentinel-1 integration requires the scientific Python dependencies."
        );
    }
    const archive = path.join(profile, "sentinel.zip");
    await execute(python, [
        "-c",
        `import runpy, pathlib, sys, zipfile, shutil
root=pathlib.Path(sys.argv[2])/'archive-demo.SAFE'
runpy.run_path(sys.argv[1])['write_safe'](root,'GRD',8,4)
with zipfile.ZipFile(sys.argv[3],'w') as archive:
 for file in root.rglob('*'):
  if file.is_file(): archive.write(file,file.relative_to(root.parent))
shutil.rmtree(root)`,
        path.resolve("examples/data/sentinel1/generate-sentinel1.py"),
        profile,
        archive
    ]);
    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);
    await chooseFile(application, archive);
    await clickRibbon(page, "Add Image");
    const image = page.getByRole("article", {
        name: "archive-demo.SAFE",
        exact: true
    });
    await expect(image.getByRole("img")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await clickRibbon(page, "Metadata");
    await expect(image).toContainText("Sentinel-1 GRD");
    await execute(python, [
        "-c",
        "import os,sys; os.unlink(sys.argv[1])",
        archive
    ]);
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(image.getByRole("img")).toBeVisible();
    await clickRibbon(page, "Metadata");
    await expect(
        image.getByRole("combobox", {
            name: "Sentinel-1 measurement",
            exact: true
        })
    ).toBeVisible();
});

test("GeoTIFF band selection preserves source values, NoData, coordinates and scenario restoration", async ({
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
    const scenario = await createScenario(application, page, profile);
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
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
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

test("SIDD products open through Scientific Imagery with source inspection and slicing", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import sarpy, numpy"]);
    } catch {
        test.skip(
            true,
            "SIDD integration requires Python with the Scientific Imagery requirements installed."
        );
    }

    const file = path.join(profile, "derived.sidd");

    await execute(python, [
        "-c",
        `import importlib.util, pathlib, sys, numpy as np
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('fixtures', sys.argv[1])
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
fixtures.SiddReaderTests().fixture(pathlib.Path(sys.argv[2]), np.arange(32, dtype='uint16').reshape(4,8) * 1000, 'MONO16I')`,
        path.resolve("tests/unit/python/sidd-reader.test.py"),
        file
    ]);

    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "derived.sidd",
        exact: true
    });

    await expect(
        source.getByRole("img", { name: "derived.sidd", exact: true })
    ).toBeVisible();
    await clickRibbon(page, "Color Scale");
    const colorDialog = page.getByRole("dialog");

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
    const exported = path.join(profile, "derived-export.png");
    const nitf = path.join(profile, "derived-export.nitf");

    for (const output of [exported, nitf]) {
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
    }
    const pngSize = await application.evaluate(
        ({ nativeImage }, filePath) =>
            nativeImage.createFromPath(filePath).getSize(),
        exported
    );

    expect(pngSize).toEqual({ width: 8, height: 4 });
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

    expect(readFileSync(nitf)).toEqual(readFileSync(file));

    await selectRibbonFor(page, "Scaling");
    await expect(
        page.getByRole("button", { name: "Scaling", exact: true })
    ).toBeDisabled();
    await clickRibbon(page, "Metadata");
    await expect(
        source.getByRole("complementary", { name: "Image metadata" })
    ).toContainText("SIDD / NITF");
    await expect(source).toContainText("MONO16I");
    await clickRibbon(page, "Pixel Values");

    const bounds = (await source.locator(".slice-viewport").boundingBox())!;
    const scale = Math.min(bounds.width / 8, bounds.height / 4);

    await page.mouse.move(
        bounds.x + (bounds.width - 8 * scale) / 2 + 3.5 * scale,
        bounds.y + (bounds.height - 4 * scale) / 2 + 2.5 * scale
    );
    await expect(source.getByRole("status")).toContainText("Row 2 · Column 3");
    await expect(source.getByRole("status")).toContainText(
        "Derived image intensity: 19000"
    );
    await clickRibbon(page, "Slice");

    const strip = source.getByRole("button", {
        name: "Horizontal slice selector for derived.sidd",
        exact: true
    });

    await strip.focus();
    await strip.press("Enter");

    const graph = page.getByRole("article", {
        name: "Horizontal slice: derived.sidd · row 2",
        exact: true
    });

    await expect(
        graph.getByRole("img", {
            name: "Derived image intensity by Column (pixel)",
            exact: true
        })
    ).toBeVisible();
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(
        source.getByRole("img", { name: "derived.sidd", exact: true })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
});

test("Raster TIFF preserves source values, colors, and legacy scenario compatibility", async ({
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
    const scenario = await createScenario(application, page, profile);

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
        page.getByRole("tab", { name: "Scientific Imagery", exact: true })
    ).toHaveCount(0);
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
    // Rewrite the saved decoder ID to simulate a scenario created before TIFF moved.
    const database = new DatabaseSync(scenario);

    try {
        const row = database
            .prepare(
                "SELECT windows FROM nova_workspace WHERE id = 'workspace'"
            )
            .get()!;
        const saved = JSON.parse(String(row.windows)) as { pluginId: string }[];

        expect(saved.every(widget => widget.pluginId === "nova.raster")).toBe(
            true
        );
        for (const widget of saved) {
            widget.pluginId = "nova.sicd";
        }
        database
            .prepare(
                "UPDATE nova_workspace SET windows = ? WHERE id = 'workspace'"
            )
            .run(JSON.stringify(saved));
    } finally {
        database.close();
    }
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(colorImage).toBeVisible();
    await expect(
        source.getByRole("img", { name: "intensity.tif", exact: true })
    ).toBeVisible();
    await expect(source).toContainText("Raster images");
    await expect(
        page.getByRole("tab", { name: "Scientific Imagery", exact: true })
    ).toHaveCount(0);
});

test("scientific polygon statistics use source values, follow scaling and restore", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import sarpy, numpy"]);
    } catch {
        test.skip(
            true,
            "Scientific region integration requires the Python image dependencies."
        );
    }

    const file = path.join(profile, "region.nitf");

    await execute(python, [
        "-c",
        `import importlib.util, pathlib, sys, numpy as np
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('fixtures', sys.argv[1])
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
data = np.full((8,8),100+0j,dtype='complex64')
data[:3,:3] = 3+4j
fixtures.SicdPreviewTests().fixture(pathlib.Path(sys.argv[2]),data)`,
        path.resolve("tests/unit/python/sicd-reader.test.py"),
        file
    ]);

    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "region.nitf",
        exact: true
    });

    await expect(
        source.getByRole("img", { name: "region.nitf", exact: true })
    ).toBeVisible();
    await clickRibbon(page, "Polygon");

    const viewport = (await source.locator(".slice-viewport").boundingBox())!;
    const scale = Math.min(viewport.width / 8, viewport.height / 8);
    const left = viewport.x + (viewport.width - 8 * scale) / 2,
        top = viewport.y + (viewport.height - 8 * scale) / 2;

    for (const [column, row] of [
        [0.1, 0.1],
        [2.9, 0.1],
        [2.9, 2.9],
        [0.1, 2.9],
        [0.1, 0.1]
    ]) {
        await page.mouse.click(left + column! * scale, top + row! * scale);
    }

    const pane = source.getByRole("region", {
        name: "Image statistics",
        exact: true
    });

    await expect(pane).toContainText("Region statistics");
    await expect(pane).toContainText("9 finite samples");

    const median = pane
        .getByText("50th percentile", { exact: true })
        .locator("..")
        .locator("dd");

    await expect(median).toHaveText("5");
    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    await expect(median).toHaveText("3");
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(median).toHaveText("3");
    await expect(source.locator(".closed-polygon")).toBeVisible();
    await clickRibbon(page, "Clear Region");
    await expect(median).toHaveText("100");
    await expect(source.locator(".closed-polygon")).toHaveCount(0);
});

test("CPHD image formation uses saved settings and restores the resulting SICD", async ({
    application,
    profile
}) => {
    test.setTimeout(120_000);

    try {
        await execute(python, ["-c", "import sarpy, numpy, lxml"]);
    } catch {
        test.skip(
            true,
            "Image formation requires the Scientific Imagery Python dependencies."
        );
    }

    const file = path.join(profile, "target.cphd");

    await execute(python, [
        "-c",
        `import runpy, pathlib, sys
sys.dont_write_bytecode = True
fixture = runpy.run_path(sys.argv[1])
fixture['FormationTests'].fixture(pathlib.Path(sys.argv[2]))`,
        path.resolve("tests/unit/python/formation.test.py"),
        file
    ]);

    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await clickRibbon(page, "Settings");

    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();

    await settings
        .getByRole("combobox", {
            name: "Output size (square pixels)",
            exact: true
        })
        .click();
    await page.getByRole("option", { name: "64", exact: true }).click();
    await settings
        .getByRole("spinbutton", { name: "Pixel spacing (m)", exact: true })
        .fill("0.5");
    await settings
        .getByRole("spinbutton", {
            name: "Maximum aperture vectors",
            exact: true
        })
        .fill("64");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "target.cphd",
        exact: true
    });

    await expect(source.getByRole("img")).toBeVisible();
    await selectRibbonFor(page, "Form SICD");
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeEnabled();
    await clickRibbon(page, "Form SICD");

    const formed = page.getByRole("article", {
        name: "target-formed.sicd",
        exact: true
    });

    await expect(formed.getByRole("img")).toBeVisible({ timeout: 60_000 });
    await expect(source).toBeVisible();
    await clickRibbon(page, "Metadata");
    await expect(formed).toContainText("SICD / NITF");
    await expect(formed).toContainText("64 × 64");
    await expect(formed).toContainText("Nova CPU backprojection");
    await selectRibbonFor(page, "Form SICD");
    await expect(
        page.getByRole("button", { name: "Form SICD", exact: true })
    ).toBeDisabled();

    const slides = page.getByRole("complementary", {
        name: "Formation products",
        exact: true
    });

    await expect(
        slides
            .getByRole("list", { name: "Processing slides" })
            .getByRole("button")
    ).toHaveCount(7);
    await slides
        .getByRole("button", { name: "1. Input phase history", exact: true })
        .click();

    const inputProduct = page.getByRole("article", {
        name: "Input phase history · target-formed.sicd",
        exact: true
    });

    await expect(
        inputProduct.getByRole("img", {
            name: "Input phase history",
            exact: true
        })
    ).toBeVisible();
    await source
        .getByRole("button", { name: "Maximize target.cphd", exact: true })
        .click();
    await expect(slides).toBeVisible();
    await source
        .getByRole("button", { name: "Restore target.cphd", exact: true })
        .click();
    await slides
        .getByRole("button", { name: "1. Input phase history", exact: true })
        .click();
    await expect(
        page.getByRole("article", {
            name: "Input phase history · target-formed.sicd",
            exact: true
        })
    ).toHaveCount(1);
    await page.screenshot({
        path: test.info().outputPath("formation-products.png")
    });
    await slides
        .getByRole("button", { name: "Close formation products", exact: true })
        .click();
    await expect(slides).toHaveCount(0);
    await expect(
        inputProduct.getByRole("img", {
            name: "Input phase history",
            exact: true
        })
    ).toBeVisible();
    await page
        .getByRole("button", { name: "Show formation products", exact: true })
        .click();
    await expect(
        slides.getByRole("button", {
            name: "1. Input phase history",
            exact: true
        })
    ).toHaveAttribute("aria-current", "step");
    await selectRibbonFor(page, "Scaling");
    await expect(
        page.getByRole("button", { name: "Scaling", exact: true })
    ).toBeDisabled();
    await slides
        .getByRole("button", { name: "1. Input phase history", exact: true })
        .press("End");
    await expect(
        formed.getByRole("img", { name: "target-formed.sicd", exact: true })
    ).toBeVisible();
    await slides
        .getByRole("button", {
            name: "3. Range-compressed profiles",
            exact: true
        })
        .click();
    await expect(
        page
            .getByRole("article", {
                name: "Range-compressed profiles · target-formed.sicd",
                exact: true
            })
            .getByRole("img", {
                name: "Range-compressed profiles",
                exact: true
            })
    ).toBeVisible();
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(
        slides.getByRole("button", {
            name: "3. Range-compressed profiles",
            exact: true
        })
    ).toHaveAttribute("aria-current", "step", { timeout: 60_000 });
    await expect(
        page
            .getByRole("article", {
                name: "Range-compressed profiles · target-formed.sicd",
                exact: true
            })
            .getByRole("img", {
                name: "Range-compressed profiles",
                exact: true
            })
    ).toBeVisible();
    await clickRibbon(page, "Settings");
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();
    await expect(
        settings.getByRole("spinbutton", {
            name: "Pixel spacing (m)",
            exact: true
        })
    ).toHaveValue("0.5");
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("SICD creates a SIDD with configured display settings and restores both products", async ({
    application,
    profile
}) => {
    test.setTimeout(120_000);

    try {
        await execute(python, ["-c", "import sarpy, numpy, scipy, lxml"]);
    } catch {
        test.skip(
            true,
            "SIDD creation requires Scientific Imagery Python dependencies."
        );
    }

    await execute(python, [
        "-c",
        `import runpy,pathlib,sys
sys.dont_write_bytecode=True
fixtures=runpy.run_path(sys.argv[1])
fixtures['source_fixture'](pathlib.Path(sys.argv[2]))`,
        path.resolve("tests/unit/python/sidd-creation.test.py"),
        profile
    ]);

    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await clickRibbon(page, "Settings");

    const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true
    });
    await settings
        .getByRole("tab", { name: "Scientific Imagery", exact: true })
        .click();

    await settings
        .getByRole("combobox", { name: "SIDD bit depth", exact: true })
        .click();
    await page.getByRole("option", { name: "16", exact: true }).click();
    await settings
        .getByRole("combobox", { name: "SIDD contrast", exact: true })
        .click();
    await page
        .getByRole("option", { name: "Linear amplitude", exact: true })
        .click();
    await settings
        .getByRole("spinbutton", {
            name: "SIDD pixel spacing (m)",
            exact: true
        })
        .fill("1");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await chooseFile(application, path.join(profile, "source.sicd"));
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "source.sicd",
        exact: true
    });

    await expect(source.getByRole("img")).toBeVisible();
    await clickRibbon(page, "Create SIDD");

    const detected = page.getByRole("article", {
        name: "source-detected.sidd",
        exact: true
    });

    // SIDD processing starts a fresh Python worker and imports the projection
    // libraries; allow for that startup cost on hosted CI runners.
    await expect(detected.getByRole("img")).toBeVisible({ timeout: 60_000 });
    await clickRibbon(page, "Metadata");
    await expect(detected).toContainText("SIDD / NITF");
    await expect(detected).toContainText("MONO16I");
    await expect(source).toBeVisible();
    await selectRibbonFor(page, "Create SIDD");
    await expect(
        page.getByRole("button", { name: "Create SIDD", exact: true })
    ).toBeDisabled();
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(detected.getByRole("img")).toBeVisible();
    await expect(source.getByRole("img")).toBeVisible();
});

test("cropping a SICD preserves a scientific source product and restores it", async ({
    application,
    profile
}) => {
    test.setTimeout(120_000);

    try {
        await execute(python, ["-c", "import sarpy, numpy"]);
    } catch {
        test.skip(
            true,
            "SICD cropping requires Scientific Imagery Python dependencies."
        );
    }

    await execute(python, [
        "-c",
        `import runpy,pathlib,sys
sys.dont_write_bytecode=True
fixtures=runpy.run_path(sys.argv[1])
fixtures['source_fixture'](pathlib.Path(sys.argv[2]))`,
        path.resolve("tests/unit/python/sidd-creation.test.py"),
        profile
    ]);

    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await chooseFile(application, path.join(profile, "source.sicd"));
    await clickRibbon(page, "Add Image");

    const source = page.getByRole("article", {
        name: "source.sicd",
        exact: true
    });

    await expect(source.getByRole("img")).toBeVisible();
    await clickRibbon(page, "Crop");

    const bounds = (await source.locator(".slice-viewport").boundingBox())!;
    const scale = Math.min(bounds.width / 64, bounds.height / 64);
    const left = bounds.x + (bounds.width - 64 * scale) / 2;
    const top = bounds.y + (bounds.height - 64 * scale) / 2;

    await page.mouse.move(left + 16.1 * scale, top + 16.1 * scale);
    await page.mouse.down();
    await page.mouse.move(left + 47.9 * scale, top + 47.9 * scale);
    await page.mouse.up();
    await source
        .getByRole("button", { name: "Create Crop", exact: true })
        .click();

    const cropped = page.getByRole("article", {
        name: "source-crop.sicd",
        exact: true
    });

    // Cropping and reopening the scientific product each start Python workers.
    await expect(cropped.getByRole("img")).toBeVisible({ timeout: 60_000 });
    await expect(cropped).toContainText("32 × 32");
    await clickRibbon(page, "Metadata");
    await expect(cropped).toContainText("SICD / NITF");
    await selectRibbonFor(page, "Create SIDD");
    await expect(
        page.getByRole("button", { name: "Create SIDD", exact: true })
    ).toBeEnabled();
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(cropped.getByRole("img")).toBeVisible({ timeout: 60_000 });
    await expect(source.getByRole("img")).toBeVisible();
});

test("CRSD receive data supports complex inspection and restores without offering image formation", async ({
    application,
    profile
}) => {
    try {
        await execute(python, ["-c", "import sarkit.crsd, numpy"]);
    } catch {
        test.skip(
            true,
            "CRSD requires SARkit in the configured Python environment."
        );
    }

    const file = path.join(profile, "signal.crsd");

    await execute(python, [
        "-B",
        "-c",
        `import runpy, pathlib, sys, numpy as np
module = runpy.run_path(sys.argv[1], run_name='fixture')
module['CrsdReaderTests'].fixture(pathlib.Path(sys.argv[2]), (np.arange(32).reshape(4,8) + 2j).astype(np.complex64), factors=[1,2,3,4])`,
        path.resolve("tests/unit/python/crsd-reader.test.py"),
        file
    ]);
    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);

    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");
    const source = page.getByRole("article", {
        name: "signal.crsd",
        exact: true
    });

    await expect(source.getByRole("img")).toBeVisible();
    await clickRibbon(page, "Metadata");
    await expect(
        source.getByRole("complementary", { name: "Image metadata" })
    ).toContainText("CRSDsar");
    await expect(source).toContainText("not a formed image");
    await expect(
        page.getByRole("tab", { name: "Scientific Imagery", exact: true })
    ).toBeVisible();
    for (const name of ["Crop", "Form SICD", "Create SIDD"]) {
        await expect(
            page.getByRole("button", { name, exact: true })
        ).toBeDisabled();
    }
    await clickRibbon(page, "Scaling");
    await expect(
        page.getByRole("menuitemradio", { name: "RCS (m²)", exact: true })
    ).toHaveAttribute("aria-disabled", "true");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    await expect(source.getByRole("img")).toBeVisible();
    // Close metadata so the image has enough room for stable fitted-coordinate inspection.
    await source
        .getByRole("button", { name: "Close metadata", exact: true })
        .click();
    await clickRibbon(page, "Pixel Values");
    const bounds = (await source.locator(".slice-viewport").boundingBox())!;
    const scale = Math.min(bounds.width / 8, bounds.height / 4);

    await page.mouse.move(
        bounds.x + (bounds.width - 8 * scale) / 2 + 3.5 * scale,
        bounds.y + (bounds.height - 4 * scale) / 2 + 2.5 * scale
    );
    await expect(source.getByRole("status")).toContainText(
        "Real component: 57"
    );
    await clickRibbon(page, "Slice");
    const strip = source.getByRole("button", {
        name: "Horizontal slice selector for signal.crsd",
        exact: true
    });

    await strip.focus();
    await strip.press("Enter");
    await expect(page.getByRole("article")).toHaveCount(2);
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(source.getByRole("img")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await clickRibbon(page, "Scaling");
    await expect(
        page.getByRole("menuitemradio", { name: "Real", exact: true })
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
});

for (const [vendor, extension, generator, writer] of [
    ["Capella", "tif", "capella/generate-capella.py", "write_capella"],
    ["ICEYE HDF5", "h5", "iceye/generate-iceye.py", "write_iceye"],
    ["ICEYE complex COG", "tif", "iceye/generate-iceye.py", "write_iceye_cog"]
]) {
    test(`native ${vendor} SLC preserves complex values and restores scientific controls`, async ({
        application,
        profile
    }) => {
        try {
            await execute(python, ["-c", "import h5py, numpy, rasterio"]);
        } catch {
            test.skip(
                true,
                "Native SLC integration requires the Scientific Imagery Python dependencies."
            );
        }
        const source = path.join(profile, `native-slc.${extension}`);
        await execute(python, [
            "-B",
            "-c",
            "import runpy,sys; runpy.run_path(sys.argv[1])[sys.argv[2]](sys.argv[3],width=8,height=4)",
            path.resolve("examples/data", generator!),
            writer!,
            source
        ]);
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");
        const image = page.getByRole("article", {
            name: path.basename(source),
            exact: true
        });
        const preview = image.getByRole("img", {
            name: path.basename(source),
            exact: true
        });
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText(
            `${vendor === "Capella" ? "Capella" : "ICEYE"} SLC`
        );
        await clickRibbon(page, "Scaling");
        await page
            .getByRole("menuitemradio", { name: "Real", exact: true })
            .click();
        await expect(image).toContainText("Real component");
        expect(
            await page.evaluate(
                source =>
                    window.images!.pixel(source, "nova.sicd", 2, 3, "real"),
                source
            )
        ).toMatchObject({ value: 4 });
        expect(
            (
                await page.evaluate(
                    source =>
                        window.images!.slice(
                            source,
                            "nova.sicd",
                            "horizontal",
                            2,
                            "imaginary"
                        ),
                    source
                )
            ).points[3]?.value
        ).toBe(4);
        for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
            await selectRibbonFor(page, action);
            await expect(
                page.getByRole("button", { name: action, exact: true })
            ).toBeDisabled();
        }
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText("Real component");
        const output = path.join(profile, "display.png");
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
    });
}

test("UAVSAR ZIP layers preserve power and complex values, coordinates, and saved selection", async ({
    application,
    profile
}) => {
    const archive = path.join(profile, "polsar.zip");
    await execute(python, [
        "-B",
        "-c",
        `import pathlib,runpy,sys,zipfile,shutil
root=pathlib.Path(sys.argv[2])/'polsar'
runpy.run_path(sys.argv[1])['write_uavsar'](root,8,4)
with zipfile.ZipFile(sys.argv[3],'w') as archive:
 for file in root.iterdir(): archive.write(file,'polsar/'+file.name)
shutil.rmtree(root)`,
        path.resolve("examples/data/uavsar/generate-uavsar.py"),
        profile,
        archive
    ]);
    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);
    await chooseFile(application, archive);
    await clickRibbon(page, "Add Image");
    const image = page.getByRole("article", {
        name: "synthetic-polsar.ann",
        exact: true
    });
    await expect(
        image.getByRole("img", { name: "synthetic-polsar.ann", exact: true })
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await clickRibbon(page, "Metadata");
    const selector = image.getByRole("combobox", { name: "UAVSAR layer" });
    await selector.click();
    await page
        .getByRole("option", { name: "MLC / HHHH (5)", exact: true })
        .click();
    await expect(image).toContainText(
        "Stored linear power (not squared again)"
    );
    const source = path.join(
        profile,
        "imports",
        readdirSync(path.join(profile, "imports"))[0]!,
        "polsar/synthetic-polsar.ann"
    );
    expect(
        await page.evaluate(
            source =>
                window.images!.pixel(source, "nova.sicd", 2, 3, undefined, 5),
            source
        )
    ).toMatchObject({ value: 6 });
    await selector.click();
    await page
        .getByRole("option", { name: "MLC / HHHV (8)", exact: true })
        .click();
    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    expect(
        await page.evaluate(
            source =>
                window.images!.pixel(source, "nova.sicd", 2, 3, "real", 8),
            source
        )
    ).toMatchObject({ value: 16 });
    await selector.click();
    await page
        .getByRole("option", { name: "GRD / HHHH (11)", exact: true })
        .click();
    await clickRibbon(page, "Axes");
    await expect(
        image.getByRole("img", {
            name: "X axis: Longitude (degree)",
            exact: true
        })
    ).toBeVisible();
    for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
        await selectRibbonFor(page, action);
        await expect(
            page.getByRole("button", { name: action, exact: true })
        ).toBeDisabled();
    }
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(
        image.getByRole("img", { name: "synthetic-polsar.ann", exact: true })
    ).toBeVisible();
    await clickRibbon(page, "Metadata");
    await expect(selector).toHaveValue("GRD / HHHH (11)");
    const output = path.join(profile, "uavsar.png");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);
    await clickRibbon(page, "Save");
    await expect.poll(() => existsSync(output)).toBe(true);
});

test("full NISAR GCOV switches between diagonal power and complex covariance and restores its term", async ({
    application,
    profile
}) => {
    const source = path.join(profile, "full-gcov.h5");
    await execute(python, [
        "-B",
        "-c",
        "import runpy,sys; runpy.run_path(sys.argv[1])['write_nisar'](sys.argv[2],'GCOV',width=8,height=4,full_covariance=True)",
        path.resolve("examples/data/nisar/generate-nisar.py"),
        source
    ]);
    const page = await application.firstWindow();
    const scenario = await createScenario(application, page, profile);
    await chooseFile(application, source);
    await clickRibbon(page, "Add Image");
    const image = page.getByRole("article", {
        name: "full-gcov.h5",
        exact: true
    });
    const preview = image.getByRole("img", {
        name: "full-gcov.h5",
        exact: true
    });
    await expect(preview).toBeVisible();
    await clickRibbon(page, "Metadata");
    const selector = image.getByRole("combobox", { name: "NISAR layer" });
    await selector.click();
    await page
        .getByRole("option", { name: "LSAR / A / HHHV (9)", exact: true })
        .click();
    await expect(image).toContainText(
        "Stored complex GCOV covariance cross-term"
    );
    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    await expect(image).toContainText("Real component");
    expect(
        await page.evaluate(
            source =>
                window.images!.pixel(source, "nova.sicd", 2, 3, "imaginary", 9),
            source
        )
    ).toMatchObject({ value: -20 });
    expect(
        (
            await page.evaluate(
                source =>
                    window.images!.slice(
                        source,
                        "nova.sicd",
                        "horizontal",
                        2,
                        "real",
                        9
                    ),
                source
            )
        ).points[3]?.value
    ).toBe(20);
    await selector.click();
    await page
        .getByRole("option", { name: "LSAR / A / HHHH (1)", exact: true })
        .click();
    await expect(image).toContainText("Stored GCOV diagonal power");
    expect(
        await page.evaluate(
            source =>
                window.images!.pixel(source, "nova.sicd", 2, 3, undefined, 1),
            source
        )
    ).toMatchObject({ value: 20 });
    await selector.click();
    await page
        .getByRole("option", { name: "LSAR / A / HHHV (9)", exact: true })
        .click();
    await clickRibbon(page, "Scaling");
    await page
        .getByRole("menuitemradio", { name: "Real", exact: true })
        .click();
    await expect(image).toContainText("Real component");
    await clickRibbon(page, "Close");
    await chooseFile(application, scenario);
    await clickRibbon(page, "Open");
    await expect(preview).toBeVisible();
    await clickRibbon(page, "Metadata");
    await expect(selector).toHaveValue("LSAR / A / HHHV (9)");
    await expect(image).toContainText("Real component");
    const output = path.join(profile, "covariance.png");
    await application.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);
    await clickRibbon(page, "Save");
    await expect.poll(() => existsSync(output)).toBe(true);
});

for (const kind of ["RIFG", "RUNW", "GUNW"]) {
    test(`NISAR ${kind} interferometric quantities and grid selections restore and export`, async ({
        application,
        profile
    }) => {
        const source = path.join(profile, `${kind.toLowerCase()}.h5`);
        await execute(python, [
            "-B",
            "-c",
            "import runpy,sys; runpy.run_path(sys.argv[1])['write_insar'](sys.argv[2],sys.argv[3],width=8,height=4)",
            path.resolve(
                "examples/data/nisar/generate-nisar-interferometry.py"
            ),
            source,
            kind
        ]);
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, source);
        await clickRibbon(page, "Add Image");
        const image = page.getByRole("article", {
            name: path.basename(source),
            exact: true
        });
        const preview = image.getByRole("img", {
            name: path.basename(source),
            exact: true
        });
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText(`NISAR ${kind}`);
        await expect(image).toContainText(
            kind === "RIFG" ? "Phase (degrees)" : "Unwrapped phase (radians)"
        );
        const first = await page.evaluate(
            ({ source, scaling }) =>
                window.images!.pixel(source, "nova.sicd", 2, 3, scaling, 1),
            {
                source,
                scaling: kind === "RIFG" ? ("phase" as const) : undefined
            }
        );
        expect(first.value).toBeCloseTo(
            kind === "RIFG" ? (0.8 * 180) / Math.PI : -0.25,
            5
        );
        const section =
            kind === "GUNW" ? "unwrappedInterferogram" : "interferogram";
        const selector = image.getByRole("combobox", { name: "NISAR layer" });
        await selector.click();
        await page
            .getByRole("option", {
                name: `LSAR / A / HH / ${section} / coherenceMagnitude (2)`,
                exact: true
            })
            .click();
        await expect(image).toContainText("Coherence magnitude (unitless)");
        expect(
            (
                await page.evaluate(
                    source =>
                        window.images!.pixel(
                            source,
                            "nova.sicd",
                            2,
                            3,
                            undefined,
                            2
                        ),
                    source
                )
            ).value
        ).toBeCloseTo(0.4, 6);
        let label = `LSAR / A / HH / ${section} / ${kind === "RIFG" ? "wrappedInterferogram" : "unwrappedPhase"} (1)`;
        if (kind === "GUNW") {
            label =
                "LSAR / A / HH / wrappedInterferogram / wrappedInterferogram (14)";
        }
        await selector.click();
        await page.getByRole("option", { name: label, exact: true }).click();
        await expect(image).toContainText(
            kind === "RUNW" ? "Unwrapped phase (radians)" : "Phase (degrees)"
        );
        await clickRibbon(page, "Axes");
        await expect(
            image.getByRole("img", {
                name:
                    kind === "GUNW"
                        ? "X axis: Easting (m)"
                        : "X axis: Slant range (m)",
                exact: true
            })
        ).toBeVisible();
        for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
            await selectRibbonFor(page, action);
            await expect(
                page.getByRole("button", { name: action, exact: true })
            ).toBeDisabled();
        }
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(selector).toHaveValue(label);
        await expect(image).toContainText(
            kind === "RUNW" ? "Unwrapped phase (radians)" : "Phase (degrees)"
        );
        const output = path.join(profile, "interferogram.png");
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
    });
}

for (const level of ["1.1", "1.5"]) {
    test(`PALSAR CEOS Level ${level} polarization restores and exports`, async ({
        application,
        profile
    }) => {
        const sourceDirectory = path.resolve(
            `examples/data/palsar/${level === "1.1" ? "alos2" : "alos"}-l${level}`
        );
        const name = readdirSync(sourceDirectory).find(name =>
            name.startsWith("LED-")
        )!;
        const source = path.join(sourceDirectory, name);
        let input = source;
        if (level === "1.1") {
            input = path.join(profile, "palsar.zip");
            const { zipSync } = await import("fflate");
            const { writeFile } = await import("node:fs/promises");
            await writeFile(
                input,
                zipSync(
                    Object.fromEntries(
                        readdirSync(sourceDirectory).map(file => [
                            file,
                            readFileSync(path.join(sourceDirectory, file))
                        ])
                    )
                )
            );
        }
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        await chooseFile(application, input);
        await clickRibbon(page, "Add Image");
        const image = page.getByRole("article", { name, exact: true });
        const preview = image.getByRole("img", { name, exact: true });
        await expect(preview).toBeVisible();
        await expect(page.getByRole("article")).toHaveCount(1);
        await clickRibbon(page, "Metadata");
        await expect(image).toContainText(
            level === "1.1" ? "ALOS-2 PALSAR-2 CEOS" : "ALOS PALSAR CEOS"
        );
        const selector = image.getByRole("combobox", {
            name: "PALSAR polarization"
        });
        await selector.click();
        await page.getByRole("option", { name: "HV", exact: true }).click();
        await expect(selector).toHaveValue("HV");
        if (level === "1.1") {
            await clickRibbon(page, "Scaling");
            await page
                .getByRole("menuitemradio", { name: "Imaginary", exact: true })
                .click();
            await expect(image).toContainText("Imaginary component");
        }
        for (const action of ["Crop", "Form SICD", "Create SIDD"]) {
            await selectRibbonFor(page, action);
            await expect(
                page.getByRole("button", { name: action, exact: true })
            ).toBeDisabled();
        }
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(preview).toBeVisible();
        await clickRibbon(page, "Metadata");
        await expect(selector).toHaveValue("HV");
        if (level === "1.1") {
            await expect(image).toContainText("Imaginary component");
        }
        const output = path.join(profile, "palsar.png");
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect.poll(() => existsSync(output)).toBe(true);
        expect(readFileSync(output).subarray(0, 8)).toEqual(
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        );
    });
}
