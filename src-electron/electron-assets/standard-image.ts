import { readFile } from "node:fs/promises";
import path from "node:path";
import { BrowserWindow, nativeImage, type NativeImage } from "electron";
import { standardImageFormat } from "./image-formats.ts";

/**
 * Decode standard still images consistently across platforms, freezing
 * animated inputs at frame zero.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param bytes - Bytes used by decode standard image.
 * @returns Decoded standard still images consistently across platforms,
 * freezing animated inputs at frame zero.
 */
export async function decodeStandardImage(
    filePath: string,
    bytes?: Buffer
): Promise<NativeImage> {
    const format = standardImageFormat(filePath);
    if (!format || format.name === "SVG") {
        throw new Error("Unsupported raster image format.");
    }
    const source = bytes ?? (await readFile(filePath));
    if (
        [".png", ".jpg", ".jpeg"].includes(path.extname(filePath).toLowerCase())
    ) {
        const image = nativeImage.createFromBuffer(source);
        if (image.isEmpty()) {
            throw new Error("Unable to decode this image.");
        }
        return image;
    }

    if (source.length > 128 * 1024 * 1024) {
        throw new Error("Standard image files must be under 128 MB.");
    }

    // A sandboxed, hidden decoder uses Chromium codecs without loading image-controlled HTML or URLs.
    const decoder = new BrowserWindow({
        show: false,
        width: 1,
        height: 1,
        webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false
        }
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const decode = async () => {
            await decoder.loadURL(
                "data:text/html,<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'\">"
            );
            return decoder.webContents.executeJavaScript(`(async () => {
                const raw = atob(${JSON.stringify(source.toString("base64"))});
                const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
                const bitmap = await createImageBitmap(new Blob([bytes], {type: ${JSON.stringify(format.mime)}}));
                try {
                    if (!bitmap.width || !bitmap.height || bitmap.width > 16384 || bitmap.height > 16384 || bitmap.width * bitmap.height > 64000000) {
                        throw new Error('Standard images must fit within 64 megapixels and 16,384 pixels per side.');
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = bitmap.width;
                    canvas.height = bitmap.height;
                    const context = canvas.getContext('2d');
                    if (!context) throw new Error('Image decoding is unavailable.');
                    context.drawImage(bitmap, 0, 0);
                    const png = canvas.toDataURL('image/png');
                    if (!png.startsWith('data:image/png;base64,')) throw new Error('Unable to allocate image pixels.');
                    return png;
                } finally {
                    bitmap.close();
                }
            })()`);
        };

        const png = await Promise.race([
            decode(),
            new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () => reject(new Error("Image decoding timed out.")),
                    30_000
                );
            })
        ]);
        const image = nativeImage.createFromDataURL(png);
        if (image.isEmpty()) {
            throw new Error("Unable to decode this image.");
        }
        return image;
    } finally {
        clearTimeout(timer);
        decoder.destroy();
    }
}
