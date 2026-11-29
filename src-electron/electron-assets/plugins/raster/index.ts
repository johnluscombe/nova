import { fileURLToPath } from "node:url";
import {
    openScientificImage,
    cropImage,
    readImageSlice,
    readImagePixel,
    readImageRegion
} from "../../scientific/index.ts";
import scientificWorker from "../../scientific/index.ts";
import type { PluginParameters } from "../../../../src/types/image.ts";
import type { Scaling } from "../../../../src/types/scaling.ts";
import type { ColorScale } from "../../../../src/types/color-scale.ts";
import path from "node:path";
import type { ImagePlugin } from "../../../image-plugins.ts";
import { writeFile } from "node:fs/promises";

const PREVIEW_MAX_WIDTH = 1600;

/** Encoding used for numerical raster previews supplied by the plugin. */
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

/** Source formats decoded by Raster's numerical Python worker. */
const NUMERICAL_RASTER_EXTENSIONS: readonly string[] = [
    ".tif",
    ".tiff",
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
];

/** Numerical rasters use the shared worker; standard images use a shared cross-platform decoder. */
function isNumericalRaster(filePath: string): boolean {
    return NUMERICAL_RASTER_EXTENSIONS.includes(
        path.extname(filePath).toLowerCase()
    );
}

export default {
    readMetadata: (file, parameters) =>
        scientificWorker.readMetadata(file, {
            ...parameters,
            scientificProviderDirectory: fileURLToPath(
                new URL(".", import.meta.url)
            )
        }),
    exportNumerical: (file, output, options, parameters) =>
        scientificWorker.exportNumerical(file, output, options, parameters),
    exportImage: (filePath, outputPath, parameters, scaling, colorScale) =>
        scientificWorker.exportImage(
            filePath,
            outputPath,
            parameters,
            scaling,
            colorScale
        ),
    readSlice: (filePath, orientation, index, parameters, scaling?: Scaling) =>
        readImageSlice(
            filePath,
            orientation,
            index,
            parameters,
            undefined,
            scaling
        ),
    readPixel: (
        filePath,
        row,
        column,
        parameters,
        scaling?: Scaling,
        peakPower?: number
    ) =>
        readImagePixel(
            filePath,
            row,
            column,
            parameters,
            undefined,
            scaling,
            peakPower
        ),
    readRegion: (
        filePath,
        polygon,
        parameters,
        scaling?: Scaling,
        peakPower?: number
    ) =>
        readImageRegion(
            filePath,
            polygon,
            parameters,
            undefined,
            scaling,
            peakPower
        ),
    /**
     * Crop decoded source pixels into a new lossless PNG without
     * overwriting the input.
     */
    async crop(filePath, directory, selection, parameters) {
        if (isNumericalRaster(filePath)) {
            return cropImage(filePath, directory, selection, parameters);
        }

        // Plugin discovery also runs in Node; load Electron only for image decoding.
        const { decodeStandardImage } = await import("../../standard-image.ts");
        const image = await decodeStandardImage(filePath);

        if (image.isEmpty()) {
            throw new Error("Unable to decode the source image.");
        }

        const output = path.join(
            directory,
            `${path.parse(filePath).name}-crop.png`
        );
        const { left: x, top: y, width, height } = selection;

        await writeFile(output, image.crop({ x, y, width, height }).toPNG(), {
            flag: "wx"
        });

        return output;
    },

    /**
     * Decode a standard still image and return source dimensions plus a bounded PNG
     * preview.
     */
    async open(
        filePath: string,
        parameters: PluginParameters = {},
        scaling?: Scaling,
        colorScale?: ColorScale,
        onProgress?: (percent: number) => void
    ) {
        if (isNumericalRaster(filePath)) {
            return openScientificImage(
                filePath,
                parameters,
                undefined,
                scaling,
                colorScale,
                onProgress
            );
        }

        // Plugin discovery also runs in Node; load Electron only for image decoding.
        const { decodeStandardImage } = await import("../../standard-image.ts");
        const image = await decodeStandardImage(filePath);

        if (image.isEmpty()) {
            throw new Error("Unable to decode this image.");
        }

        const { width, height } = image.getSize();
        const preview = image.resize({
            width: Math.min(width, PREVIEW_MAX_WIDTH)
        });

        return {
            width,
            height,
            supportsNumericalExport: false,
            supportsPreviewStatistics: true,
            supportsSourcePixels: false,
            supportsSourceSlices: false,
            supportsSourceRegions: false,
            previewDataUrl: `${PNG_DATA_URL_PREFIX}${preview.toPNG().toString("base64")}`
        };
    }
} satisfies ImagePlugin;
