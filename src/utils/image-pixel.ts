import type { PixelData } from "@nova/plugin-sdk";
import { REC709_LUMINANCE_WEIGHTS } from "../constants/image-data";
import type { ImageInfo } from "../types/image";
import { isStandardImage } from "../types/image-edit";

let cachedPath = "";
let cachedImage: Promise<HTMLImageElement> | undefined;

/**
 * Decode one cached original for precise eyedropper sampling without repeated
 * IPC.
 *
 * @param image - Source image information and its current viewing state.
 * @returns Cached decoded source pixels for precise inspection.
 */
function originalImage(image: ImageInfo): Promise<HTMLImageElement> {
    if (cachedPath !== image.path || !cachedImage) {
        cachedPath = image.path;
        cachedImage = (async () => {
            const decoded = new Image();
            decoded.src =
                /\.svg$/i.test(image.path) || !window.images?.editorSource
                    ? image.previewDataUrl!
                    : await window.images.editorSource(image.path);
            await decoded.decode();
            return decoded;
        })();
        cachedImage.catch(() => {
            if (cachedPath === image.path) {
                cachedImage = undefined;
            }
        });
    }
    return cachedImage;
}

/**
 * Sample the displayed preview, without allocating a full-resolution canvas.
 *
 * @param image - Source image information and its current viewing state.
 * @param row - Zero-based source row position.
 * @param column - Zero-based source column position.
 * @returns The sampled preview pixel and its color values.
 */
export async function previewPixel(
    image: ImageInfo,
    row: number,
    column: number
): Promise<PixelData> {
    if (!image.previewDataUrl) {
        throw new Error("This image has no preview.");
    }

    const standard = isStandardImage(image);
    const decoded = standard ? await originalImage(image) : new Image();
    if (!standard) {
        decoded.src = image.previewDataUrl;
        await decoded.decode();
    }

    const width = image.width ?? decoded.naturalWidth;
    const height = image.height ?? decoded.naturalHeight;

    if (
        !Number.isSafeInteger(row) ||
        !Number.isSafeInteger(column) ||
        row < 0 ||
        column < 0 ||
        row >= height ||
        column >= width
    ) {
        throw new Error("Pixel is outside the image.");
    }

    const canvas = document.createElement("canvas");

    canvas.width = canvas.height = 1;

    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error("Pixel sampling is unavailable.");
    }

    const x = Math.min(
        decoded.naturalWidth - 1,
        Math.floor(((column + 0.5) * decoded.naturalWidth) / width)
    );
    const y = Math.min(
        decoded.naturalHeight - 1,
        Math.floor(((row + 0.5) * decoded.naturalHeight) / height)
    );

    context.drawImage(decoded, x, y, 1, 1, 0, 0, 1, 1);

    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;

    return {
        value:
            alpha === 0
                ? null
                : REC709_LUMINANCE_WEIGHTS[0] * red! +
                  REC709_LUMINANCE_WEIGHTS[1] * green! +
                  REC709_LUMINANCE_WEIGHTS[2] * blue!,
        valueLabel: "Preview luminance (0–255)",
        ...(standard && {
            rgba: [red!, green!, blue!, alpha!] as [
                number,
                number,
                number,
                number
            ],
            hex:
                "#" +
                [red!, green!, blue!]
                    .map(value => value.toString(16).padStart(2, "0"))
                    .join("")
                    .toUpperCase()
        })
    };
}
