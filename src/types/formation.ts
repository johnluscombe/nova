/**
 * A diagnostic slide produced during image formation; the final slide has the
 * identifier "final".
 */
export interface FormationProduct {
    id: string;

    title: string;

    description: string;

    previewDataUrl: string;
}

/**
 * Validate bounded PNG diagnostic previews with unique identifiers and a
 * final-image slide.
 */
export function validateFormationProducts(value: unknown): FormationProduct[] {
    if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
        throw new Error("Invalid formation products.");
    }

    const ids = new Set<string>();
    const products = value.map((item: FormationProduct) => {
        if (
            !item ||
            typeof item.id !== "string" ||
            !/^[a-z][a-z0-9-]{0,40}$/.test(item.id) ||
            ids.has(item.id) ||
            typeof item.title !== "string" ||
            !item.title.trim() ||
            item.title.length > 100 ||
            typeof item.description !== "string" ||
            item.description.length > 2000 ||
            typeof item.previewDataUrl !== "string" ||
            item.previewDataUrl.length > 2 * 1024 * 1024 ||
            !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(
                item.previewDataUrl
            )
        ) {
            throw new Error("Invalid formation product preview.");
        }

        ids.add(item.id);

        return {
            id: item.id,
            title: item.title,
            description: item.description,
            previewDataUrl: item.previewDataUrl
        };
    });

    if (products.at(-1)?.id !== "final") {
        throw new Error("Formation products must end with the final image.");
    }

    return products;
}
