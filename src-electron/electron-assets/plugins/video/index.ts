import { open } from "node:fs/promises";
import path from "node:path";
import type { ImagePlugin } from "@nova/plugin-sdk";
import { videoFormat } from "../../video-formats.ts";

export default {
    /**
     * Inspect a container header without reading or copying the entire video
     * into memory.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns Inspected a container header without reading or copying the
     * entire video into memory.
     */
    async open(filePath) {
        const format = videoFormat(filePath);
        if (!format) {
            throw new Error("Unsupported video container.");
        }
        const file = await open(filePath, "r");
        try {
            const info = await file.stat();
            if (!info.isFile() || info.size < 16) {
                throw new Error("This is not a readable video file.");
            }
            const header = Buffer.alloc(64);
            const { bytesRead } = await file.read(header, 0, header.length, 0);
            const extension = path.extname(filePath).toLowerCase();

            let valid;

            if ([".webm", ".mkv"].includes(extension)) {
                valid = header.subarray(0, 4).toString("hex") === "1a45dfa3";
            } else {
                if ([".ogg", ".ogv"].includes(extension)) {
                    valid = header.toString("ascii", 0, 4) === "OggS";
                } else {
                    valid = ["ftyp", "moov", "mdat", "wide", "free"].includes(
                        header.toString("ascii", 4, 8)
                    );
                }
            }
            if (bytesRead < 16 || !valid) {
                throw new Error(
                    `This file does not contain a recognizable ${format.name} container.`
                );
            }
            return {
                media: { kind: "video" as const, mimeType: format.mime },
                metadata: {
                    Container: format.name,
                    "MIME type": format.mime,
                    Playback:
                        "Codec support depends on the bundled media decoder"
                },
                supportsCrop: false,
                supportsSourcePixels: false,
                supportsSourceSlices: false,
                supportsSourceRegions: false,
                supportsSourceColorScale: false
            };
        } finally {
            await file.close();
        }
    }
} satisfies ImagePlugin;
