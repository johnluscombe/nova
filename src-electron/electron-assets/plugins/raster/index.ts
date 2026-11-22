import {
    openScientificImage,
    cropImage,
    readImageSlice,
    readImagePixel,
    readImageRegion
} from "../scientific-imagery/index.ts";
import scientificWorker from "../scientific-imagery/index.ts";
import type { PluginParameters } from "../../../../src/types/image.ts";
import type { Scaling } from "../../../../src/types/scaling.ts";
import type { ColorScale } from "../../../../src/types/color-scale.ts";
import path from "node:path";
import type { ImagePlugin } from "../../../image-plugins.ts";
import { readFile, writeFile } from "node:fs/promises";
import { nativeImage } from "electron";

/** Numerical rasters use the shared worker; PNG and JPEG use Electron's decoder. */
function isNumericalRaster(filePath: string): boolean {
    return [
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
    ].includes(path.extname(filePath).toLowerCase());
}

export default {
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

        const image = nativeImage.createFromBuffer(await readFile(filePath));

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
     * Decode a PNG or JPEG and return source dimensions plus a bounded PNG
     * preview.
     */
    async open(
        filePath: string,
        parameters: PluginParameters = {},
        scaling?: Scaling,
        colorScale?: ColorScale
    ) {
        if (isNumericalRaster(filePath)) {
            return openScientificImage(
                filePath,
                parameters,
                undefined,
                scaling,
                colorScale
            );
        }

        const image = nativeImage.createFromBuffer(await readFile(filePath));

        if (image.isEmpty()) {
            throw new Error("Unable to decode this JPG/PNG image.");
        }

        const { width, height } = image.getSize();
        const preview = image.resize({ width: Math.min(width, 1600) });

        return {
            width,
            height,
            supportsSourcePixels: false,
            supportsSourceSlices: false,
            supportsSourceRegions: false,
            previewDataUrl: `data:image/png;base64,${preview.toPNG().toString("base64")}`
        };
    }
} satisfies ImagePlugin;
