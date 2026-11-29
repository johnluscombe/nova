import { parseMetadataAxes } from "./metadata-axes.ts";
/** sicd plugin entry; the host supplies the shared toolkit location. */
import type { ImagePlugin } from "../../../image-plugins.ts";

let implementation: ImagePlugin;

export default {
    interpretMetadataAxes: parseMetadataAxes,
    async initialize(context) {
        if (!context.scientific) {
            throw new Error(
                "Nova's scientific toolkit service is unavailable."
            );
        }
        const { createScientificPlugin } = await import(
            context.scientific.module
        );
        implementation = createScientificPlugin("sicd", undefined, {
            supportsCrop: true
        });
        await implementation.initialize?.(context);
    },
    readMetadata: (...args) => implementation.readMetadata!(...args),
    open: (...args) => implementation.open!(...args),
    canOpen: (...args) => implementation.canOpen!(...args),
    exportNumerical: (...args) => implementation.exportNumerical!(...args),
    exportImage: (...args) => implementation.exportImage!(...args),
    crop: (...args) => implementation.crop!(...args),
    readPixel: (...args) => implementation.readPixel!(...args),
    readSlice: (...args) => implementation.readSlice!(...args),
    readRegion: (...args) => implementation.readRegion!(...args)
} satisfies ImagePlugin;
