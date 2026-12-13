import type {
    ClassificationPolicy,
    ClassificationMarking
} from "@/types/classification";
import type { ImageInfo } from "@/types/image";

/**
 * Expand standard short level names while retaining any following
 * compartment/releasability text.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Expanded classification text with any suffix preserved.
 */
export function expandClassificationLabel(value: string): string {
    const names: Record<string, string> = {
        U: "UNCLASSIFIED",
        C: "CONFIDENTIAL",
        S: "SECRET",
        TS: "TOP SECRET"
    };
    return value
        .trim()
        .replace(
            /^(TS|U|C|S)(?=\s*(?:\/\/|$))/i,
            code => names[code.toUpperCase()]!
        );
}

/**
 * Read exact metadata keys first, then nested case-insensitive paths, without
 * searching unrelated text.
 *
 * @param metadata - Original source metadata used to interpret the operation.
 * @param key - Property, dataset, or settings key to resolve.
 * @returns The matching metadata value, or undefined when absent.
 */
function metadataValue(metadata: unknown, key: string): unknown {
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
        return;
    }
    const entries = Object.entries(metadata);
    const direct = entries.find(
        ([name]) => name.toLowerCase() === key.toLowerCase()
    );
    if (direct) {
        return direct[1];
    }
    const [head, ...tail] = key.split(".");
    if (!tail.length) {
        return;
    }
    const parent = entries.find(
        ([name]) => name.toLowerCase() === head!.toLowerCase()
    );
    return metadataValue(parent?.[1], tail.join("."));
}

/**
 * Display explicit product markings with expanded level names; policy defines
 * colors, never inferred rank.
 *
 * @param image - Source image information and its current viewing state.
 * @param policy - Administrator-provided classification display policy.
 * @returns Explicit source classification marking, when available.
 */
export function productClassification(
    image: ImageInfo,
    policy: ClassificationPolicy
): ClassificationMarking | null {
    if (!policy.products.enabled) {
        return null;
    }
    for (const key of policy.products.metadataKeys) {
        const value = metadataValue(image.metadata, key);
        if (typeof value !== "string" || !value.trim()) {
            continue;
        }
        const rawLabel = value.trim();
        const label = expandClassificationLabel(rawLabel);
        const styles = Object.entries(policy.products.styles);
        const style = (styles.find(
            ([name]) => name.toLowerCase() === rawLabel.toLowerCase()
        ) ??
            styles.find(
                ([name]) => name.toLowerCase() === label.toLowerCase()
            ))?.[1];
        return {
            label,
            background: style?.background ?? "#333333",
            foreground: style?.foreground ?? "#ffffff"
        };
    }
    return null;
}

/**
 * Show every distinct source marking for multi-product views without inventing
 * a classification hierarchy.
 *
 * @param images - Images used by combined product classification.
 * @param policy - Administrator-provided classification display policy.
 * @returns Distinct markings from all contributing source images.
 */
export function combinedProductClassification(
    images: ImageInfo[],
    policy: ClassificationPolicy
): ClassificationMarking | null {
    const markings = images
        .map(image => productClassification(image, policy))
        .filter(
            (marking): marking is ClassificationMarking => marking !== null
        );
    const unique = [
        ...new Map(markings.map(marking => [marking.label, marking])).values()
    ];
    if (!unique.length) {
        return null;
    }
    if (unique.length === 1) {
        return unique[0]!;
    }
    return {
        label: `Sources: ${unique.map(marking => marking.label).join(" | ")}`,
        background: "#333333",
        foreground: "#ffffff"
    };
}
