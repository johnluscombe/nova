/** Administrator-selected display colors and the exact banner marking. */
export interface ClassificationMarking {
    label: string;

    background: string;

    foreground: string;
}

/** Read-only startup policy; absent configuration leaves classification banners disabled. */
export interface ClassificationPolicy {
    application: ClassificationMarking | null;

    products: {
        enabled: boolean;

        /** Case-insensitive metadata field names or dot-separated object paths. */
        metadataKeys: string[];

        /** Optional exact-label styles; unrecognized markings use neutral colors. */
        styles: Record<string, { background: string; foreground: string }>;
    };
}

export const DEFAULT_CLASSIFICATION_POLICY: ClassificationPolicy = {
    application: null,
    products: {
        enabled: false,
        metadataKeys: [
            "Classification",
            "Security Classification",
            "CollectionID.Classification",
            "ProductCreation.Classification.classification"
        ],
        styles: {}
    }
};

/**
 * Reject malformed admin configuration rather than silently disabling
 * configured banners.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated administrator classification display policy.
 */
export function validateClassificationPolicy(
    value: unknown
): ClassificationPolicy {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Classification policy must be a JSON object.");
    }
    const config = value as Record<string, unknown>;
    for (const key of Object.keys(config)) {
        if (!["application", "products"].includes(key)) {
            throw new Error(`Unknown classification policy key: ${key}`);
        }
    }
    const application =
        config.application == null ? null : marking(config.application);
    const products = config.products === undefined ? {} : config.products;
    if (!products || typeof products !== "object" || Array.isArray(products)) {
        throw new Error("products must be an object.");
    }
    const product = products as Record<string, unknown>;
    for (const key of Object.keys(product)) {
        if (!["enabled", "metadataKeys", "styles"].includes(key)) {
            throw new Error(`Unknown products policy key: ${key}`);
        }
    }
    if (product.enabled !== undefined && typeof product.enabled !== "boolean") {
        throw new Error("products.enabled must be a boolean.");
    }

    let keys;

    if (product.metadataKeys === undefined) {
        keys = DEFAULT_CLASSIFICATION_POLICY.products.metadataKeys;
    } else {
        keys = product.metadataKeys;
    }
    if (
        !Array.isArray(keys) ||
        !keys.length ||
        keys.length > 32 ||
        keys.some(
            key => typeof key !== "string" || !key.trim() || key.length > 200
        )
    ) {
        throw new Error("metadataKeys must contain 1–32 nonempty field names.");
    }
    const rawStyles = product.styles === undefined ? {} : product.styles;
    if (
        !rawStyles ||
        typeof rawStyles !== "object" ||
        Array.isArray(rawStyles) ||
        Object.keys(rawStyles).length > 100
    ) {
        throw new Error("styles must be an object with up to 100 labels.");
    }
    const styles: ClassificationPolicy["products"]["styles"] = {};
    for (const [label, style] of Object.entries(rawStyles)) {
        if (
            !style ||
            typeof style !== "object" ||
            Array.isArray(style) ||
            Object.keys(style).some(
                key => !["background", "foreground"].includes(key)
            )
        ) {
            throw new Error(
                "Product styles must specify background/foreground hex colors."
            );
        }
        const parsed = marking({ ...style, label });
        Object.defineProperty(styles, label, {
            value: {
                background: parsed.background,
                foreground: parsed.foreground
            },
            enumerable: true
        });
    }
    return {
        application,
        products: {
            enabled: product.enabled === true,
            metadataKeys: keys.map(key => String(key).trim()),
            styles
        }
    };
}

/**
 * Restrict styles to literal hex colors and plain bounded text, never HTML or
 * CSS fragments.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Result restricted to styles to literal hex colors and plain bounded
 * text, never HTML or CSS fragments.
 */
function marking(value: unknown): ClassificationMarking {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("A marking must be an object.");
    }
    const item = value as Record<string, unknown>;
    if (
        Object.keys(item).some(
            key => !["label", "background", "foreground"].includes(key)
        )
    ) {
        throw new Error(
            "Unknown banner field; use label, background, and foreground."
        );
    }

    if (
        typeof item.label !== "string" ||
        !item.label.trim() ||
        item.label.length > 512
    ) {
        throw new Error("Classification labels must contain 1–512 characters.");
    }
    const background =
        item.background === undefined ? "#333333" : item.background;
    const foreground =
        item.foreground === undefined ? "#ffffff" : item.foreground;
    if (
        ![background, foreground].every(
            color => typeof color === "string" && /^#[\da-f]{6}$/i.test(color)
        )
    ) {
        throw new Error(
            "Banner colors must use six-digit hex values, such as #008000."
        );
    }
    return {
        label: item.label.trim(),
        background: background as string,
        foreground: foreground as string
    };
}

declare global {
    /** Startup classification policy exposed by the trusted preload bridge. */
    interface Window {
        /** Immutable startup policy supplied by Electron preload; no renderer mutation API. */
        classificationPolicy?: ClassificationPolicy;
    }
}
