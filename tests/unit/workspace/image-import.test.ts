import { test, expect } from "vitest";
import {
    mkdtemp,
    mkdir,
    writeFile,
    readFile,
    readdir,
    rm
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import {
    prepareImport,
    readMetadata,
    matchMetadata,
    extractImages
} from "../../../src-electron/image-import";

test("ENVI ZIP keeps paired files and opens each header once", async () => {
    await fixture(async directory => {
        const archive = path.join(directory, "envi.zip");
        await writeFile(
            archive,
            zipSync({
                "cube.hdr": strToU8("ENVI\nsamples = 2"),
                "cube.dat": new Uint8Array([1, 2]),
                "plain.hdr": strToU8("ENVI\nsamples = 2"),
                plain: new Uint8Array([3, 4]),
                "other.png": new Uint8Array([5])
            })
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["hdr", "dat", "png"])
        );
        expect(result.errors).toEqual([]);
        expect(
            result.entries.map(entry => path.basename(entry.filePath)).sort()
        ).toEqual(["cube.hdr", "other.png", "plain.hdr"]);
        const header = result.entries.find(entry =>
            entry.filePath.endsWith("cube.hdr")
        )!.filePath;
        expect(await readFile(header.replace(/\.hdr$/, ".dat"))).toEqual(
            Buffer.from([1, 2])
        );
        expect(
            await readFile(path.join(path.dirname(header), "plain"))
        ).toEqual(Buffer.from([3, 4]));
    });
});

/**
 * Create and clean up isolated files for an import or metadata association
 * test.
 */
async function fixture(run: (directory: string) => Promise<void>) {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-import-"));

    try {
        await run(directory);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

test("metadata matching uses shared JSON, product stems and explicit asset references", () => {
    const one = {
        path: "/metadata/collection.json",
        name: "collection.json",
        data: { sensor: "SAR" }
    };

    expect(matchMetadata("/images/a.tif", [one])).toEqual([one]);

    const json = [
        {
            path: "/metadata/collection_metadata.json",
            name: "collection_metadata.json",
            data: {}
        },
        {
            path: "/metadata/assets.json",
            name: "assets.json",
            data: {
                assets: {
                    image: {
                        href: "https://example.test/files/other.tif?download=1"
                    }
                }
            }
        }
    ];

    expect(matchMetadata("/images/collection_SICD.nitf", json)).toEqual([
        json[0]
    ]);
    expect(matchMetadata("/images/other.tif", json)).toEqual([json[1]]);
    expect(matchMetadata("/images/unknown.tif", json)).toEqual([]);
});
test("ZIP import extracts supported nested images and associates JSON", () =>
    fixture(async directory => {
        const archive = path.join(directory, "collection.zip");

        await writeFile(
            archive,
            zipSync({
                "collection/image.tif": strToU8("TIFF bytes"),
                "collection/image.sidd": strToU8("SIDD bytes"),
                "collection/meta.json": strToU8('{"sensor":"Test SAR"}'),
                "ignore.txt": strToU8("ignore"),
                "__MACOSX/._image.tif": strToU8("ignore")
            })
        );

        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["tif", "sidd"])
        );

        expect(result.errors).toEqual([]);
        expect(result.entries).toHaveLength(2);
        expect(await readFile(result.entries[0]!.filePath, "utf8")).toBe(
            "TIFF bytes"
        );
        expect(result.entries[0]!.metadata[0]?.data).toEqual({
            sensor: "Test SAR"
        });
        expect(result.entries[1]!.metadata[0]?.path).toBe(
            result.entries[0]!.metadata[0]?.path
        );
    }));
test("ZIP traversal fails without leaving extracted files", () =>
    fixture(async directory => {
        const archive = path.join(directory, "bad.zip");
        const imports = path.join(directory, "imports");

        for (const name of [
            "../escape.tif",
            "..\\escape.tif",
            "/absolute.tif",
            "C:/escape.tif"
        ]) {
            await writeFile(
                archive,
                zipSync({
                    [name]: strToU8("bad"),
                    "image.tif": strToU8("valid")
                })
            );
            await expect(
                extractImages(archive, imports, new Set(["tif"]))
            ).rejects.toThrow("Unsafe ZIP entry");
            expect(await readdir(imports)).toEqual([]);
        }
    }));
test("invalid metadata is reported without discarding the rest of the import", () =>
    fixture(async directory => {
        const image = path.join(directory, "image.tif");
        const json = path.join(directory, "metadata.json");

        await writeFile(image, "fixture");
        await writeFile(json, "bad JSON");

        const result = await prepareImport(
            [image, image, json],
            path.join(directory, "imports"),
            new Set(["tif"])
        );

        expect(result.entries).toHaveLength(1);
        expect(result.entries[0]!.metadata[0]?.error).toBeTruthy();
        expect(result.errors[0]).toContain("metadata.json");
        expect(
            (await readMetadata(path.join(directory, "missing.json"))).error
        ).toBeTruthy();
        await writeFile(json, '\uFEFF{"value":42}');
        expect((await readMetadata(json)).data).toEqual({ value: 42 });
        await writeFile(json, " ".repeat(5 * 1024 * 1024 + 1));
        expect((await readMetadata(json)).error).toContain("exceeds 5 MB");
    }));

test("imports reject excessive metadata and report unsupported or unmatched input", () =>
    fixture(async directory => {
        const imports = path.join(directory, "imports");
        const json = path.join(directory, "alone.json");
        await writeFile(json, "{}");
        expect(
            (await readMetadata(path.join(directory, "image.png"))).error
        ).toContain("JSON file");
        await expect(
            prepareImport(
                Array.from({ length: 33 }, (_, i) =>
                    path.join(directory, `${i}.json`)
                ),
                imports,
                new Set(["tif"])
            )
        ).rejects.toThrow(/at most 32/);
        const result = await prepareImport(
            [json, path.join(directory, "missing.zip")],
            imports,
            new Set(["tif"])
        );
        expect(result.errors.join("\n")).toContain("No image match");
        expect(result.errors.join("\n")).toContain("No supported images");
        expect(result.errors.join("\n")).toContain("missing.zip");
        const empty = path.join(directory, "empty.zip");
        await writeFile(
            empty,
            zipSync({ "notes.txt": strToU8("not imagery") })
        );
        expect(await extractImages(empty, imports, new Set(["tif"]))).toEqual(
            []
        );
        expect(await readdir(imports)).toEqual([]);
    }));

test("ZIP member-count limits stop resource exhaustion and clean partial extraction", () =>
    fixture(async directory => {
        const archive = path.join(directory, "many.zip");
        const imports = path.join(directory, "imports");
        await writeFile(
            archive,
            zipSync(
                Object.fromEntries(
                    Array.from({ length: 10001 }, (_, i) => [
                        `${i}.txt`,
                        new Uint8Array()
                    ])
                )
            )
        );
        await expect(
            extractImages(archive, imports, new Set(["tif"]))
        ).rejects.toThrow(/10,000 entries/);
        expect(await readdir(imports)).toEqual([]);
    }));

test("SAFE ZIP imports retain annotations and open one manifest instead of detached TIFFs", () =>
    fixture(async directory => {
        const archive = path.join(directory, "sentinel.zip");
        await writeFile(
            archive,
            zipSync({
                "scene.SAFE/manifest.safe": strToU8("<manifest />"),
                "scene.SAFE/annotation/source.xml": strToU8("<product />"),
                "scene.SAFE/annotation/calibration/calibration-source.xml":
                    strToU8("<calibration />"),
                "scene.SAFE/measurement/source.tiff": strToU8("measurement"),
                "ordinary.tif": strToU8("standalone")
            })
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["safe", "tif", "tiff"])
        );
        expect(result.errors).toEqual([]);
        expect(
            result.entries.map(entry => path.basename(entry.filePath)).sort()
        ).toEqual(["manifest.safe", "ordinary.tif"]);
        const manifest = result.entries.find(entry =>
            entry.filePath.endsWith("manifest.safe")
        )!;
        expect(
            await readFile(
                path.join(
                    path.dirname(manifest.filePath),
                    "annotation",
                    "source.xml"
                ),
                "utf8"
            )
        ).toBe("<product />");
        expect(
            await readFile(
                path.join(
                    path.dirname(manifest.filePath),
                    "annotation",
                    "calibration",
                    "calibration-source.xml"
                ),
                "utf8"
            )
        ).toBe("<calibration />");
    }));

test("dropped SAFE directories resolve to a stable manifest file", () =>
    fixture(async directory => {
        const product = path.join(directory, "scene.SAFE");
        await mkdir(product);
        await writeFile(path.join(product, "manifest.safe"), "<manifest />");
        const result = await prepareImport(
            [product, path.join(product, "manifest.safe")],
            path.join(directory, "imports"),
            new Set(["safe"])
        );
        expect(result.entries.map(entry => entry.filePath)).toEqual([
            path.join(product, "manifest.safe")
        ]);
    }));

test("UAVSAR ZIP retains annotation and polarimetric rasters but opens one product", async () => {
    await fixture(async directory => {
        const archive = path.join(directory, "polsar.zip");
        await writeFile(
            archive,
            zipSync({
                "product/demo.ann": strToU8(
                    "slcHH = HH.slc ; source\nmlcHHHH = HHHH.mlc\ngrdHHVV = HHVV.grd\n"
                ),
                "product/HH.slc": new Uint8Array([1]),
                "product/HHHH.mlc": new Uint8Array([2]),
                "product/HHVV.grd": new Uint8Array([3]),
                "other.png": new Uint8Array([4])
            })
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["ann", "slc", "mlc", "grd", "png"])
        );
        expect(
            result.entries.map(item => path.basename(item.filePath)).sort()
        ).toEqual(["demo.ann", "other.png"]);
        const annotation = result.entries.find(item =>
            item.filePath.endsWith("demo.ann")
        )!;
        expect(
            await readFile(
                path.join(path.dirname(annotation.filePath), "HHVV.grd")
            )
        ).toEqual(Buffer.from([3]));
    });
});

test("CEOS ZIP retains native companions and imports each product once", async () => {
    await fixture(async directory => {
        const product = "ALOS2000000000-240101-UBSL1.1__A";
        const other = "ALPSR000000000-P1.5__A";
        const archive = path.join(directory, "ceos.zip");
        const prefixes = [
            "VOL-ALOS2",
            "LED-ALOS2",
            "IMG-HH-ALOS2",
            "IMG-HV-ALOS2",
            "IMG-HH-ALPSR"
        ];
        await writeFile(
            archive,
            zipSync(
                Object.fromEntries([
                    ...["VOL-", "LED-", "IMG-HH-", "IMG-HV-", "TRL-"].map(
                        prefix => [`ceos/${prefix}${product}`, strToU8(prefix)]
                    ),
                    [`ceos/IMG-HH-${other}`, strToU8("other")],
                    ["ceos/notes.exe", strToU8("ignored")],
                    ["plain.png", strToU8("png")]
                ])
            )
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["png"]),
            prefixes
        );
        expect(result.errors).toEqual([]);
        expect(
            result.entries.map(entry => path.basename(entry.filePath)).sort()
        ).toEqual([`IMG-HH-${other}`, `LED-${product}`, "plain.png"]);
        const entry = result.entries.find(entry =>
            path.basename(entry.filePath).startsWith("LED-")
        )!;
        expect((await readdir(path.dirname(entry.filePath))).sort()).toEqual(
            [
                `IMG-HH-${other}`,
                `IMG-HH-${product}`,
                `IMG-HV-${product}`,
                `LED-${product}`,
                `TRL-${product}`,
                `VOL-${product}`
            ].sort()
        );
        const withoutPlugin = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["png"])
        );
        expect(
            withoutPlugin.entries.map(entry => path.basename(entry.filePath))
        ).toEqual(["plain.png"]);
    });
});

test("TerraSAR-X SSC ZIP groups its COSAR measurements under the native XML", async () => {
    await fixture(async directory => {
        const name = "TSX1_SAR__SSC___SM_S_SRA_demo.xml";
        const archive = path.join(directory, "ssc.zip");
        await writeFile(
            archive,
            zipSync({
                [`product/${name}`]: strToU8("<level1Product />"),
                "product/IMAGEDATA/image_HH.cos": strToU8("HH"),
                "product/IMAGEDATA/image_HV.cos": strToU8("HV"),
                "product/ANNOTATION/GEOREF.xml": strToU8("<geolocationGrid />"),
                "other.cos": strToU8("standalone")
            })
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["cos", "safe"]),
            ["TSX1_SAR__SSC"]
        );
        expect(result.errors).toEqual([]);
        expect(
            result.entries.map(entry => path.basename(entry.filePath)).sort()
        ).toEqual([name, "other.cos"]);
        const entry = result.entries.find(
            entry => path.basename(entry.filePath) === name
        )!;
        expect(
            await readFile(
                path.join(
                    path.dirname(entry.filePath),
                    "IMAGEDATA/image_HV.cos"
                ),
                "utf8"
            )
        ).toBe("HV");
        const direct = await prepareImport(
            [path.join(path.dirname(entry.filePath), "IMAGEDATA/image_HH.cos")],
            path.join(directory, "imports"),
            new Set(["cos"]),
            ["TSX1_SAR__SSC"]
        );
        expect(direct.entries).toHaveLength(1);
    });
});

test("RADARSAT product.xml imports one widget and preserves RCM sibling imagery", async () => {
    await fixture(async directory => {
        const archive = path.join(directory, "radar.zip");
        await writeFile(
            archive,
            zipSync({
                "rs2/product.xml": strToU8(
                    '<product xmlns="http://www.rsi.ca/rs2/prod/xml/schemas" />'
                ),
                "rs2/image_HH.tif": strToU8("HH"),
                "rcm/metadata/product.xml": strToU8(
                    '<product xmlns="http://www.rsi.ca/rcm/prod/xml/schemas" />'
                ),
                "rcm/imagery/image_HH.tif": strToU8("RCM-HH"),
                "rcm/metadata/calibration/lut.xml": strToU8("<lut />"),
                "other.tif": strToU8("other"),
                "unknown.xml": strToU8("<unknown />")
            })
        );
        const result = await prepareImport(
            [archive],
            path.join(directory, "imports"),
            new Set(["tif"]),
            [],
            ["product.xml"]
        );
        expect(result.errors).toEqual([]);
        expect(result.entries).toHaveLength(3);
        expect(
            result.entries.filter(
                entry => path.basename(entry.filePath) === "product.xml"
            )
        ).toHaveLength(2);
        const entry = result.entries.find(
            entry => path.basename(path.dirname(entry.filePath)) === "metadata"
        )!;
        expect(
            await readFile(
                path.resolve(
                    path.dirname(entry.filePath),
                    "../imagery/image_HH.tif"
                ),
                "utf8"
            )
        ).toBe("RCM-HH");
        expect(
            await readFile(
                path.join(path.dirname(entry.filePath), "calibration/lut.xml"),
                "utf8"
            )
        ).toBe("<lut />");
    });
});

test("unsupported image types explain how to install their optional reader", async () => {
    await fixture(async directory => {
        const result = await prepareImport(
            [path.join(directory, "product.h5")],
            directory,
            new Set(["png"])
        );
        expect(result.entries).toEqual([]);
        expect(result.errors.join("\n")).toContain(
            "Install a plugin for this file type"
        );
        expect(result.errors.join("\n")).not.toContain("Attach Metadata");
    });
});
