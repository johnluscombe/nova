import { readFile } from "node:fs/promises";
import {
    DEFAULT_CLASSIFICATION_POLICY,
    validateClassificationPolicy,
    type ClassificationPolicy
} from "../src/types/classification";

/**
 * Fixed machine-level locations, deliberately independent of user preferences
 * and environment overrides.
 *
 * @param platform - Target operating-system identifier.
 * @returns Fixed machine-level locations, deliberately independent of user
 * preferences and environment overrides.
 */
export function classificationPolicyPath(platform: string): string {
    if (platform === "darwin") {
        return "/Library/Application Support/Nova/classification.json";
    }
    if (platform === "win32") {
        return "C:\\ProgramData\\Nova\\classification.json";
    }
    return "/etc/nova/classification.json";
}

/**
 * Read administrator policy once at startup; only a missing file means banners
 * are disabled.
 *
 * @param file - Local file or path used by this operation.
 * @returns Administrator policy once at startup; only a missing file means
 * banners are disabled.
 */
export async function loadClassificationPolicy(
    file: string
): Promise<ClassificationPolicy> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
            return structuredClone(DEFAULT_CLASSIFICATION_POLICY);
        }
        throw new Error(
            `Unable to read classification policy ${file}: ${cause instanceof Error ? cause.message : String(cause)}`
        );
    }
    if (Buffer.byteLength(text) > 128 * 1024) {
        throw new Error("Classification policy exceeds 128 KB.");
    }
    try {
        return validateClassificationPolicy(JSON.parse(text));
    } catch (cause) {
        throw new Error(
            `Invalid classification policy ${file}: ${cause instanceof Error ? cause.message : String(cause)}`
        );
    }
}
