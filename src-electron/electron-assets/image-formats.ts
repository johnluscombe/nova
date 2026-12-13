/** Browser-supported standard image families; numerical rasters keep their scientific tools. */
export const standardImageFormats: Record<
    string,
    { name: string; mime: string }
> = {
    ".png": { name: "PNG", mime: "image/png" },
    ".jpg": { name: "JPEG", mime: "image/jpeg" },
    ".jpeg": { name: "JPEG", mime: "image/jpeg" },
    ".svg": { name: "SVG", mime: "image/svg+xml" },
    ".webp": { name: "WebP", mime: "image/webp" },
    ".gif": { name: "GIF", mime: "image/gif" },
    ".bmp": { name: "BMP", mime: "image/bmp" },
    ".avif": { name: "AVIF", mime: "image/avif" },
    ".ico": { name: "ICO", mime: "image/x-icon" }
};

/**
 * Resolve file-extension metadata consistently in the host and renderer.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @returns Resolved file-extension metadata consistently in the host and
 * renderer.
 */
export function standardImageFormat(filePath: string) {
    const extension = filePath.toLowerCase().match(/\.[^.\\/]+$/)?.[0];
    return extension ? standardImageFormats[extension] : undefined;
}
