/** One readable metadata document; source content remains unchanged. */
export interface MetadataDocument {
    title: string;

    content: string;
}

/**
 * Indent element-only XML while preserving mixed content and xml:space text.
 *
 * @param source - Original source product, image, or dataset.
 * @returns Readable XML with mixed content and xml:space preserved.
 */
export function formatMetadataXml(source: string): string {
    const document = new DOMParser().parseFromString(source, "application/xml");
    if (document.querySelector("parsererror")) {
        return source;
    }
    const serializer = new XMLSerializer();

    function indent(element: Element, depth: number): void {
        const children = Array.from(element.childNodes);
        if (
            depth >= 128 ||
            element.getAttribute("xml:space") === "preserve" ||
            children.some(
                child =>
                    (child.nodeType === Node.TEXT_NODE ||
                        child.nodeType === Node.CDATA_SECTION_NODE) &&
                    child.textContent?.trim()
            ) ||
            !children.some(child => child.nodeType === Node.ELEMENT_NODE)
        ) {
            return;
        }
        const nodes: Node[] = [];
        for (const child of children) {
            if (
                child.nodeType === Node.TEXT_NODE &&
                !child.textContent?.trim()
            ) {
                continue;
            }
            if (child.nodeType === Node.ELEMENT_NODE) {
                indent(child as Element, depth + 1);
            }
            nodes.push(
                document.createTextNode("\n" + "  ".repeat(depth + 1)),
                child
            );
        }
        nodes.push(document.createTextNode("\n" + "  ".repeat(depth)));
        element.replaceChildren(...nodes);
    }

    indent(document.documentElement, 0);

    const declaration = source.match(/^\s*(<\?xml[^?]*\?>)/)?.[1];
    return [
        declaration,
        ...Array.from(document.childNodes).map(node =>
            serializer.serializeToString(node)
        )
    ]
        .filter(Boolean)
        .join("\n");
}

/**
 * Pretty-print JSON and show embedded XML as readable documents rather than
 * escaped strings.
 *
 * @param format - Requested source or output format identifier.
 * @param source - Original source product, image, or dataset.
 * @returns Readable metadata documents, including embedded XML.
 */
export function metadataDocuments(
    format: string,
    source: string
): MetadataDocument[] {
    if (format === "xml") {
        return [{ title: "XML", content: formatMetadataXml(source) }];
    }
    if (format !== "json") {
        return [{ title: "Source metadata", content: source }];
    }
    try {
        const embedded: MetadataDocument[] = [];

        function visit(value: unknown, path: string): unknown {
            if (
                typeof value === "string" &&
                value.trimStart().startsWith("<")
            ) {
                const parsed = new DOMParser().parseFromString(
                    value,
                    "application/xml"
                );
                if (!parsed.querySelector("parsererror")) {
                    embedded.push({
                        title: path,
                        content: formatMetadataXml(value)
                    });
                    return `[XML shown below: ${path}]`;
                }
            }
            if (Array.isArray(value)) {
                return value.map((item, index) =>
                    visit(item, `${path}[${index}]`)
                );
            }
            if (value && typeof value === "object") {
                return Object.fromEntries(
                    Object.entries(value).map(([key, item]) => [
                        key,
                        visit(item, path ? `${path}.${key}` : key)
                    ])
                );
            }
            return value;
        }

        const value = visit(JSON.parse(source), "");
        return [
            { title: "JSON", content: JSON.stringify(value, null, 2) },
            ...embedded
        ];
    } catch {
        return [{ title: "Source metadata", content: source }];
    }
}
