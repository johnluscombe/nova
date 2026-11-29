import type { ImageInfo } from "../../../../src/types/image";
import type { FormationSettings } from "./formation";
import type { SiddSettings } from "./sidd";

/** Capabilities supplied by the scientific processing extension, not the viewer shell. */
export interface ProductCreationCapabilities {
    supportsFormSicd?: boolean;

    supportsCreateSidd?: boolean;
}

/** Retained scientific processing bridge for a future independently packaged plugin. */
export interface ProductCreationAPI {
    formSicd(
        filePath: string,
        pluginId: string,
        settings: FormationSettings
    ): Promise<ImageInfo>;

    createSidd(
        filePath: string,
        pluginId: string,
        settings: SiddSettings
    ): Promise<ImageInfo>;
}
