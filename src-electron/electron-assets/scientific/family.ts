import { parseScientificMetadataAxes } from "./metadata-axes.ts";
/** Adapt shared processing tools into independently installed product-family plugins. */
import shared, { identifyScientificImage } from "./index.ts";
import type { ImagePlugin } from "../../image-plugins.ts";
import type { PluginParameters } from "../../../src/types/image.ts";

/** Create a family decoder whose Python provider lives in its own plugin directory. */
export function createScientificPlugin(
    family: string,
    sourceSelectorLabel?: string
): ImagePlugin {
    let directory: string | undefined;
    const parametersFor = (
        parameters: PluginParameters = {}
    ): PluginParameters =>
        directory
            ? { ...parameters, scientificProviderDirectory: directory }
            : parameters;
    return {
        ...(["sicd", "sidd"].includes(family)
            ? {
                  interpretMetadataAxes: (
                      value: unknown,
                      image: import("../../../src/types/metadata").MetadataImageContext
                  ) =>
                      parseScientificMetadataAxes(
                          value,
                          image,
                          family as "sicd" | "sidd"
                      )
              }
            : {}),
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
                ...(sourceSelectorLabel ? { sourceSelectorLabel } : {}),
                supportsCrop: image.supportsCrop ?? family === "sicd",
                supportsFormSicd:
                    family === "cphd" && image.metadata?.Format === "CPHD",
                supportsCreateSidd:
                    family === "sicd" &&
                    image.metadata?.Format === "SICD / NITF"
            };
        },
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
            ),
        ...(family === "cphd"
            ? {
                  formSicd: (file, output, settings, parameters) =>
                      shared.formSicd(
                          file,
                          output,
                          settings,
                          parametersFor(parameters)
                      )
              }
            : {}),
        ...(family === "sicd"
            ? {
                  createSidd: (file, output, settings, parameters) =>
                      shared.createSidd(
                          file,
                          output,
                          settings,
                          parametersFor(parameters)
                      )
              }
            : {})
    };
}
