import path from "node:path";
import { Marked } from "marked";
import type { Plugin } from "vite";

/**
 * Compile trusted manual Markdown at build time, with bundled local images.
 *
 * @param source - Original source product, image, or dataset.
 * @param filename - Filename used by compile chapter.
 * @returns Compile trusted manual Markdown at build time, with bundled local
 * images.
 */
export function compileChapter(source: string, filename: string): string {
    const markdown = new Marked({ renderer: { html: () => "" } });
    const tokens = markdown.lexer(source);
    const [title, summary] = tokens.filter(token => token.type !== "space");
    const basename = path.basename(filename, ".md");

    if (
        !/^\d{2}-[a-z0-9-]+$/.test(basename) ||
        title?.type !== "heading" ||
        title.depth !== 1 ||
        summary?.type !== "paragraph"
    ) {
        throw new Error(
            `${filename}: use NN-chapter-id.md, a # title, and a summary paragraph.`
        );
    }

    const id = basename.replace(/^\d{2}-/, "");
    const imports: string[] = [];
    const replacements: string[] = [];
    tokens.splice(0, tokens.indexOf(summary) + 1);

    void markdown.walkTokens(tokens, token => {
        if (token.type === "image") {
            if (!/^\.\.?\//.test(token.href)) {
                throw new Error(
                    `${filename}: manual images must use relative local paths.`
                );
            }

            const asset = `image${imports.length}`;
            const placeholder = `__NOVA_MANUAL_${asset}__`;
            imports.push(`import ${asset} from ${JSON.stringify(token.href)};`);
            replacements.push(
                `.replaceAll(${JSON.stringify(placeholder)}, ${asset})`
            );
            token.href = placeholder;
        }
        if (
            token.type === "link" &&
            /^(?:\.\/)?\d{2}-[a-z0-9-]+\.md$/.test(token.href)
        ) {
            token.href =
                "#" + path.basename(token.href, ".md").replace(/^\d{2}-/, "");
        }
    });

    return `${imports.join("\n")}
export default {
    id: ${JSON.stringify(id)},
    title: ${JSON.stringify(title.text)},
    summary: ${JSON.stringify(summary.text)},
    searchText: ${JSON.stringify(source.toLocaleLowerCase())},
    html: ${JSON.stringify(markdown.parser(tokens))}${replacements.join("")}
};`;
}

/**
 * Transform chapter files into modules for both live editing and offline
 * builds.
 *
 * @returns Transform chapter files into modules for both live editing and
 * offline builds.
 */
export function manualMarkdown(): Plugin {
    return {
        name: "nova-manual-markdown",
        enforce: "pre",
        transform(source, id) {
            if (!id.endsWith(".md")) {
                return;
            }

            return { code: compileChapter(source, id), map: null };
        }
    };
}
