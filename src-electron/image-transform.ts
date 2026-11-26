import { decodeStandardImage } from "./electron-assets/standard-image";
import { standardImageFormat } from "../src/types/image-edit";
import { nativeImage } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ImageTransform } from "../src/types/image-edit";

/** Map source pixels into a quarter-turn or reflection without interpolation. */
export function transformBitmap(
    source: Uint8Array,
    width: number,
    height: number,
    operation: ImageTransform
) {
    const turn = operation.startsWith("rotate");
    const outputWidth = turn ? height : width;
    const outputHeight = turn ? width : height;
    const data = Buffer.alloc(source.length);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const dx =
                operation === "rotate-right"
                    ? height - 1 - y
                    : operation === "rotate-left"
                      ? y
                      : operation === "flip-horizontal"
                        ? width - 1 - x
                        : x;
            const dy =
                operation === "rotate-right"
                    ? x
                    : operation === "rotate-left"
                      ? width - 1 - x
                      : operation === "flip-vertical"
                        ? height - 1 - y
                        : y;
            const from = (y * width + x) * 4;
            data.set(
                source.subarray(from, from + 4),
                (dy * outputWidth + dx) * 4
            );
        }
    }
    return { data, width: outputWidth, height: outputHeight };
}

/** Write an independent full-resolution edit, retaining vectors for SVG inputs. */
export async function transformImage(
    filePath: string,
    directory: string,
    operation: ImageTransform,
    width: number,
    height: number
) {
    if (
        ![
            "rotate-left",
            "rotate-right",
            "flip-horizontal",
            "flip-vertical"
        ].includes(operation)
    ) {
        throw new Error("Unsupported image transformation.");
    }
    const extension = path.extname(filePath).toLowerCase();
    if (!standardImageFormat(filePath)) {
        throw new Error(
            "Rotation and reflection require a supported standard image."
        );
    }
    const source = await readFile(filePath);
    const output = path.join(
        directory,
        `${path.parse(filePath).name}${extension === ".svg" ? ".svg" : ".png"}`
    );
    if (extension === ".svg") {
        if (
            ![width, height].every(n => Number.isSafeInteger(n) && n > 0) ||
            source.length > 16 * 1024 * 1024
        ) {
            throw new Error("SVG dimensions or source size are unsupported.");
        }
        const turn = operation.startsWith("rotate");
        const matrix =
            operation === "rotate-right"
                ? `0 1 -1 0 ${height} 0`
                : operation === "rotate-left"
                  ? `0 -1 1 0 0 ${width}`
                  : operation === "flip-horizontal"
                    ? `-1 0 0 1 ${width} 0`
                    : `1 0 0 -1 0 ${height}`;
        await writeFile(
            output,
            `<svg xmlns="http://www.w3.org/2000/svg" width="${turn ? height : width}" height="${turn ? width : height}"><image width="${width}" height="${height}" transform="matrix(${matrix})" href="data:image/svg+xml;base64,${source.toString("base64")}"/></svg>`,
            { flag: "wx" }
        );
    } else {
        const image = await decodeStandardImage(filePath, source);
        if (image.isEmpty()) {
            throw new Error("Unable to decode this image.");
        }
        const size = image.getSize();
        const result = transformBitmap(
            image.toBitmap(),
            size.width,
            size.height,
            operation
        );
        await writeFile(
            output,
            nativeImage
                .createFromBitmap(result.data, {
                    width: result.width,
                    height: result.height
                })
                .toPNG(),
            { flag: "wx" }
        );
    }
    return output;
}
