import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ImagePlugin } from "@nova/plugin-sdk";

const SVG_MAX_SOURCE_BYTES = 16 * 1024 * 1024;

/** Namespace required by generated SVG documents. */
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** Source validation rule for an SVG element; preserves the existing matching policy. */
const SVG_ELEMENT_PATTERN = /<svg(?:\s|>)/;

/** Encoding used for SVG previews and embedded crop sources. */
const SVG_DATA_URL_PREFIX = "data:image/svg+xml;base64,";

/** Shared source-size validation message for opening and cropping SVGs. */
const SVG_SIZE_ERROR = "SVG images must be under 16 MB.";

export default {
    async readMetadata(filePath) {
        const source = await readFile(filePath);
        if (source.length > SVG_MAX_SOURCE_BYTES) {
            throw new Error(SVG_SIZE_ERROR);
        }
        return { format: "xml" as const, content: source.toString("utf8") };
    },
    /**
     * Create a clipped SVG containing the original vector image at its
     * source viewport dimensions.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param directory - Local directory containing the relevant source or
     * generated files.
     * @param selection - Selected source bounds, indices, or coordinate
     * identifiers.
     * @returns A clipped SVG containing the original vector image at its
     * source viewport dimensions.
     */
    async crop(filePath, directory, selection) {
        const source = await readFile(filePath);

        if (source.length > SVG_MAX_SOURCE_BYTES) {
            throw new Error(SVG_SIZE_ERROR);
        }

        const { left, top, width, height, sourceWidth, sourceHeight } =
            selection;
        const output = path.join(
            directory,
            `${path.parse(filePath).name}-crop.svg`
        );
        const svg = `<svg xmlns="${SVG_NAMESPACE}" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}"><image width="${sourceWidth}" height="${sourceHeight}" href="${SVG_DATA_URL_PREFIX}${source.toString("base64")}"/></svg>`;

        await writeFile(output, svg, { flag: "wx" });

        return output;
    },

    /**
     * Validate and load a size-limited SVG as an image data URL without
     * injecting markup into the document.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns Validated and load a size-limited SVG as an image data URL
     * without injecting markup into the document.
     */
    async open(filePath) {
        const bytes = await readFile(filePath);

        if (bytes.length > SVG_MAX_SOURCE_BYTES) {
            throw new Error(SVG_SIZE_ERROR);
        }

        const source = bytes.toString("utf8").replace(/^\uFEFF/, "");

        if (!SVG_ELEMENT_PATTERN.test(source)) {
            throw new Error("This file does not contain an SVG image.");
        }

        // Preserve vector resolution; the host uses an img, never inline SVG/HTML.
        return {
            supportsPreviewStatistics: true,
            rasterizePreviewOnSave: true,
            previewDataUrl: `${SVG_DATA_URL_PREFIX}${Buffer.from(source).toString("base64")}`
        };
    }
} satisfies ImagePlugin;
