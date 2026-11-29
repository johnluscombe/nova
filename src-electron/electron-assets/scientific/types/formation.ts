/**
 * Settings for experimental CPHD-to-SICD CPU backprojection; these control the
 * output grid and sampled aperture.
 */
export interface FormationSettings {
    algorithm: "backprojection";

    /** Square output side length in pixels: 64, 128, 256, or 512. */
    imageSize: number;

    /** Output sample spacing in meters; zero requests automatic spacing. */
    pixelSpacing: number;

    /** Maximum number of aperture vectors used for backprojection (8–4096). */
    maxVectors: number;

    /** Aperture weighting applied during formation. */
    window: "hann" | "uniform";
}

export const defaultFormationSettings: FormationSettings = {
    algorithm: "backprojection",
    imageSize: 256,
    pixelSpacing: 0,
    maxVectors: 512,
    window: "hann"
};

/**
 * Validate supported backprojection settings and return a detached
 * settings object.
 */
export function validateFormationSettings(value: unknown): FormationSettings {
    const settings = value as FormationSettings | null;

    if (
        !settings ||
        settings.algorithm !== "backprojection" ||
        ![64, 128, 256, 512].includes(settings.imageSize) ||
        !Number.isFinite(settings.pixelSpacing) ||
        settings.pixelSpacing < 0 ||
        settings.pixelSpacing > 1000 ||
        !Number.isSafeInteger(settings.maxVectors) ||
        settings.maxVectors < 8 ||
        settings.maxVectors > 4096 ||
        !["hann", "uniform"].includes(settings.window)
    ) {
        throw new Error(
            "Choose a valid image size, spacing (0–1000 m), aperture length (8–4096 vectors), and window."
        );
    }

    return {
        algorithm: settings.algorithm,
        imageSize: settings.imageSize,
        pixelSpacing: settings.pixelSpacing,
        maxVectors: settings.maxVectors,
        window: settings.window
    };
}

export {
    validateFormationProducts,
    type FormationProduct
} from "../../../../src/types/formation";
