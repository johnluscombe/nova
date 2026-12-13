import type { PluginProcessingChain } from "@nova/plugin-sdk";

/**
 * Validate bounded plugin thumbnails and absolute native product paths.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated bounded plugin thumbnails and absolute native product
 * paths.
 */
export function validateProcessingChain(value: unknown): PluginProcessingChain {
    const chain = value as PluginProcessingChain;
    if (
        !chain ||
        typeof chain.title !== "string" ||
        chain.title.length > 200 ||
        !Array.isArray(chain.products) ||
        !chain.products.length ||
        chain.products.length > 20
    ) {
        throw new Error("Invalid processing chain.");
    }
    const identifiers = new Set<string>();
    for (const product of chain.products) {
        if (
            !product ||
            typeof product.id !== "string" ||
            !/^[a-z0-9-]{1,80}$/.test(product.id) ||
            identifiers.has(product.id) ||
            typeof product.title !== "string" ||
            !product.title.trim() ||
            product.title.length > 200 ||
            typeof product.path !== "string" ||
            !/^(?:\/|[a-zA-Z]:[\\/]|\\\\)/.test(product.path) ||
            typeof product.previewDataUrl !== "string" ||
            product.previewDataUrl.length > 512_000 ||
            !/^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(
                product.previewDataUrl
            )
        ) {
            throw new Error("Invalid processing chain product.");
        }
        identifiers.add(product.id);
    }
    return chain;
}
