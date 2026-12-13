/**
 * A numerical image fixture with only a preview, exercising renderer
 * fallbacks.
 *
 * @param statistics - Source statistics indexed by their human-readable
 * labels.
 * @returns A numerical image fixture with only a preview, exercising renderer
 * fallbacks.
 */
export function previewPluginFiles(statistics?: Record<string, number>) {
    return {
        "preview/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.preview",
            name: "Preview-only scientific image",
            main: "index.ts",
            extensions: ["preview"]
        }),
        "preview/index.ts": `import { readFile } from 'node:fs/promises';
        export default {
            async open(file) {
                const svg = await readFile(file, 'utf8');
                return {
                    statistics: ${JSON.stringify(statistics)},
                    metadata: { "Statistics quantity": "Preview luminance (0–255)" },
                    width: Number(svg.match(/width="(\\d+)"/)[1]),
                    height: Number(svg.match(/height="(\\d+)"/)[1]),
                    previewDataUrl: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
                };
            }
        };`
    };
}
