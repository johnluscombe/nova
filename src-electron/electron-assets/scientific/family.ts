import type { ImagePlugin, PluginParameters } from "@nova/plugin-sdk";
/** Adapt shared processing tools into independently installed product-family plugins. */
import shared, { identifyScientificImage } from "./index.ts";

/**
 * Create a family decoder whose Python provider lives in its own plugin
 * directory.
 *
 * @param family - Family used by create scientific plugin.
 * @param sourceSelectorLabel - Source selector label used by create scientific
 * plugin.
 * @param defaults - Fallback settings used when no saved value is available.
 * @returns A family decoder whose Python provider lives in its own plugin
 * directory.
 */
export function createScientificPlugin(
    family: string,
    sourceSelectorLabel?: string,
    defaults: { supportsCrop?: boolean } = {}
): ImagePlugin {
    let directory: string | undefined;

    const parametersFor = (
        parameters: PluginParameters = {}
    ): PluginParameters => {
        if (directory) {
            return { ...parameters, scientificProviderDirectory: directory };
        }
        return parameters;
    };

    return {
        initialize(context) {
            directory = context.directory;
        },
        canOpen: async (filePath, parameters) =>
            (await identifyScientificImage(
                filePath,
                parametersFor(parameters)
            )) === family,
        open: async (filePath, parameters, scaling, colorScale, onProgress) => {
            const image = await shared.open(
                filePath,
                parametersFor(parameters),
                scaling,
                colorScale,
                onProgress
            );
            return {
                ...image,
                ...(sourceSelectorLabel && { sourceSelectorLabel }),
                supportsCrop:
                    image.supportsCrop ?? defaults.supportsCrop ?? false
            };
        },
        readMetadata: (file, parameters) =>
            shared.readMetadata(file, parametersFor(parameters)),
        exportNumerical: (file, output, options, parameters) =>
            shared.exportNumerical(
                file,
                output,
                options,
                parametersFor(parameters)
            ),
        exportImage: (file, output, parameters, scaling, colors) =>
            shared.exportImage(
                file,
                output,
                parametersFor(parameters),
                scaling,
                colors
            ),
        crop: (file, output, selection, parameters) =>
            shared.crop(file, output, selection, parametersFor(parameters)),
        readPixel: (file, row, column, parameters, scaling, peak) =>
            shared.readPixel(
                file,
                row,
                column,
                parametersFor(parameters),
                scaling,
                peak
            ),
        readSlice: (file, orientation, index, parameters, scaling) =>
            shared.readSlice(
                file,
                orientation,
                index,
                parametersFor(parameters),
                scaling
            ),
        readRegion: (file, polygon, parameters, scaling, peak) =>
            shared.readRegion(
                file,
                polygon,
                parametersFor(parameters),
                scaling,
                peak
            )
    };
}
