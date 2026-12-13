import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { nativeImage } from "electron";
import { standardImageFormat } from "../src/types/image-edit";
import type { ImageTransform } from "../src/types/image-edit";
import { decodeStandardImage } from "./electron-assets/standard-image";

/**
 * Map source pixels into a quarter-turn or reflection without interpolation.
 *
 * @param source - Original source product, image, or dataset.
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @param operation - Operation callback or identifier to execute.
 * @returns Mapped source pixels into a quarter-turn or reflection without
 * interpolation.
 */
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
            let dx;

            if (operation === "rotate-right") {
                dx = height - 1 - y;
            } else {
                if (operation === "rotate-left") {
                    dx = y;
                } else {
                    if (operation === "flip-horizontal") {
                        dx = width - 1 - x;
                    } else {
                        dx = x;
                    }
                }
            }

            let dy;

            if (operation === "rotate-right") {
                dy = x;
            } else {
                if (operation === "rotate-left") {
                    dy = width - 1 - x;
                } else {
                    if (operation === "flip-vertical") {
                        dy = height - 1 - y;
                    } else {
                        dy = y;
                    }
                }
            }
            const from = (y * width + x) * 4;
            data.set(
                source.subarray(from, from + 4),
                (dy * outputWidth + dx) * 4
            );
        }
    }
    return { data, width: outputWidth, height: outputHeight };
}

/**
 * Write an independent full-resolution edit, retaining vectors for SVG inputs.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param directory - Local directory containing the relevant source or
 * generated files.
 * @param operation - Operation callback or identifier to execute.
 * @param width - Width in the coordinate system used by this operation.
 * @param height - Height in the coordinate system used by this operation.
 * @returns Write an independent full-resolution edit, retaining vectors for
 * SVG inputs.
 */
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

        let matrix;

        if (operation === "rotate-right") {
            matrix = `0 1 -1 0 ${height} 0`;
        } else {
            if (operation === "rotate-left") {
                matrix = `0 -1 1 0 0 ${width}`;
            } else {
                if (operation === "flip-horizontal") {
                    matrix = `-1 0 0 1 ${width} 0`;
                } else {
                    matrix = `1 0 0 -1 0 ${height}`;
                }
            }
        }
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
