/** sicd plugin entry; the host supplies the shared toolkit location. */
import type { ImagePlugin } from "../../../image-plugins.ts";

let implementation: ImagePlugin;

export default {
    interpretMetadataAxes: (...args) =>
        implementation.interpretMetadataAxes!(...args),
    async initialize(context) {
        if (!context.scientific) {
            throw new Error(
                "Nova's scientific toolkit service is unavailable."
            );
        }
        const { createScientificPlugin } = await import(
            context.scientific.module
        );
        implementation = createScientificPlugin("sicd");
        await implementation.initialize?.(context);
    },
    open: (...args) => implementation.open!(...args),
    canOpen: (...args) => implementation.canOpen!(...args),
    exportNumerical: (...args) => implementation.exportNumerical!(...args),
    exportImage: (...args) => implementation.exportImage!(...args),
    crop: (...args) => implementation.crop!(...args),
    readPixel: (...args) => implementation.readPixel!(...args),
    readSlice: (...args) => implementation.readSlice!(...args),
    readRegion: (...args) => implementation.readRegion!(...args),
    createSidd: (...args) => implementation.createSidd!(...args)
} satisfies ImagePlugin;
