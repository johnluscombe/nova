import { constants } from "node:fs";
import { copyFile, open, rename, rm, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

/** UAVSAR rasters require their annotation; Save exports a display raster. */
export const uavsarExtensions = new Set([".ann", ".slc", ".mlc", ".grd"]);

const nitfExtensions = new Set([".sidd", ".sicd", ".nitf", ".ntf"]);
/** ENVI sources require a header and binary payload; Save exports a visual raster. */
export const enviExtensions = new Set([
    ".hdr",
    ".dat",
    ".img",
    ".bin",
    ".raw",
    ".bil",
    ".bip",
    ".bsq",
    ".sli",
    ".envi"
]);
export const rasterExportExtensions = [
    "png",
    "jpg",
    "jpeg",
    "tif",
    "tiff",
    "bmp",
    "webp"
];

/** Native CEOS products consist of a leader and one or more measurements. */
export function isPalsarSource(source: string): boolean {
    return /^(?:VOL-|LED-|IMG-(?:HH|HV|VH|VV)-)(?:ALPSR|ALOS2)/i.test(
        path.basename(source)
    );
}

/** TerraSAR-X XML products and COSAR measurements export the selected visualization. */
export function isTerraSarSource(source: string): boolean {
    return (
        [".cos", ".cosar"].includes(path.extname(source).toLowerCase()) ||
        /^(?:TSX1|TDX1)_SAR__(?:SSC|MGD|GEC|EEC).*\.xml$/i.test(
            path.basename(source)
        )
    );
}

/** RADARSAT XML entry points own multi-file products; Save exports a visualization. */
export function isRadarsatSource(source: string): boolean {
    return path.basename(source).toLowerCase() === "product.xml";
}

/** Confirm the actual container before allowing alternate NITF filename suffixes. */
async function isNitf(source: string): Promise<boolean> {
    const file = await open(source, "r");

    try {
        const header = Buffer.alloc(9);
        const { bytesRead } = await file.read(header, 0, header.length, 0);

        return (
            bytesRead === header.length &&
            header.toString("ascii") === "NITF02.10"
        );
    } finally {
        await file.close();
    }
}

/** Save native files or atomically replace a raster export without modifying source data. */
export class ImageSaver {
    /**
     * Ask for a destination on every save. Cancellation leaves existing files
     * unchanged; successful saves retain source data or encode a raster copy.
     */
    async save(
        source: string,
        choose: (suggestedPath: string) => Promise<string | null>,
        convert?: (source: string, output: string) => Promise<void>,
        forceRaster = false
    ): Promise<string | null> {
        if (typeof source !== "string" || !path.isAbsolute(source)) {
            throw new Error("Choose an image with a valid source file.");
        }

        const sourcePath = path.resolve(source);
        const info = await stat(sourcePath);

        if (!info.isFile()) {
            throw new Error("The image source is not a file.");
        }

        const destination = await choose(sourcePath);

        if (!destination) {
            return null;
        }

        const target = path.resolve(destination);
        const extension = path.extname(sourcePath).toLowerCase();
        const targetExtension = path.extname(target).toLowerCase();
        if (
            enviExtensions.has(extension) &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "ENVI is a header/data pair. Choose a raster format to export the selected band."
            );
        }
        if (
            uavsarExtensions.has(extension) &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "UAVSAR is an annotation/raster product. Choose a raster format to export the selected layer."
            );
        }
        if (
            extension === ".safe" &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "SAFE is a multi-file product. Choose a raster format to export the selected measurement."
            );
        }
        if (
            isPalsarSource(sourcePath) &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "PALSAR CEOS is a multi-file product. Choose a raster format to export the selected polarization."
            );
        }
        if (
            isTerraSarSource(sourcePath) &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "TerraSAR-X Save exports a raster visualization. Preserve the original XML/measurement product separately."
            );
        }
        if (
            isRadarsatSource(sourcePath) &&
            !rasterExportExtensions.includes(targetExtension.slice(1))
        ) {
            throw new Error(
                "RADARSAT is a multi-file product. Choose a raster format to export the selected polarization."
            );
        }
        const sameEncoding = [
            [".jpg", ".jpeg"],
            [".tif", ".tiff"]
        ].some(
            extensions =>
                extensions.includes(extension) &&
                extensions.includes(targetExtension)
        );
        let conversion =
            !!convert &&
            forceRaster &&
            rasterExportExtensions.includes(targetExtension.slice(1));

        if (targetExtension !== extension && !sameEncoding) {
            if (
                nitfExtensions.has(extension) &&
                [".nitf", ".ntf"].includes(targetExtension)
            ) {
                if (!(await isNitf(sourcePath))) {
                    throw new Error(
                        "This source is not a NITF 2.1 container. Conversion from its source format to NITF is not supported."
                    );
                }
            } else if (
                rasterExportExtensions.includes(targetExtension.slice(1)) &&
                convert
            ) {
                conversion = true;
            } else {
                throw new Error(
                    `Save this image with its original ${extension || "file"} extension. Format conversion is not supported.`
                );
            }
        }

        if (target === sourcePath && conversion) {
            throw new Error(
                "Choose a different filename for a color-mapped export to preserve the source image."
            );
        }

        if (target !== sourcePath) {
            const temporary = path.join(
                path.dirname(target),
                `.nova-save-${randomUUID()}${targetExtension}`
            );

            try {
                if (conversion) {
                    await convert!(sourcePath, temporary);
                } else {
                    await copyFile(
                        sourcePath,
                        temporary,
                        constants.COPYFILE_EXCL
                    );
                }
                await rename(temporary, target);
            } finally {
                await rm(temporary, { force: true });
            }
        }

        return target;
    }
}
