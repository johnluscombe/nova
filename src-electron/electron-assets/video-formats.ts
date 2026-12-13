/** Containers routed to Chromium's video player; codec support is determined during playback. */
export const videoFormats: Record<string, { name: string; mime: string }> = {
    ".mp4": { name: "MP4", mime: "video/mp4" },
    ".m4v": { name: "M4V", mime: "video/mp4" },
    ".webm": { name: "WebM", mime: "video/webm" },
    ".ogv": { name: "Ogg video", mime: "video/ogg" },
    ".ogg": { name: "Ogg video", mime: "video/ogg" },
    ".mov": { name: "QuickTime MOV", mime: "video/quicktime" },
    ".mkv": { name: "Matroska MKV", mime: "video/x-matroska" }
};

/**
 * Portable extension lookup shared by the host and bundled plugin.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @returns Portable extension lookup shared by the host and bundled plugin.
 */
export function videoFormat(filePath: string) {
    const extension = filePath.toLowerCase().match(/\.[^.\\/]+$/)?.[0];
    return extension ? videoFormats[extension] : undefined;
}
