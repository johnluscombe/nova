import path from "node:path";
import instrumentation from "istanbul-lib-instrument";
import { normalizePath, type Plugin } from "vite";

/**
 * Add Istanbul execution counters to renderer modules without losing their
 * original TypeScript/Vue locations. quasar.config.ts registers this plugin
 * only when NOVA_COVERAGE=1, keeping counters out of ordinary app builds.
 *
 * @returns Add Istanbul execution counters to renderer modules without losing
 * their original TypeScript/Vue locations. quasar.config.ts registers this
 * plugin only when NOVA_COVERAGE=1, keeping counters out of ordinary app
 * builds.
 */
export function coverageInstrumentation(): Plugin {
    // Vite has already compiled the source to JavaScript by the time we run.
    // Accept ES module syntax and store counters on globalThis.__coverage__,
    // where the Playwright coverage fixture can read them from each renderer.
    const instrumenter = instrumentation.createInstrumenter({
        esModules: true,
        coverageGlobalScope: "globalThis",
        coverageGlobalScopeFunc: false,
        // Downstream Vite transforms also need a map for the code we generate.
        produceSourceMap: true
    });
    // Vite uses forward slashes even on Windows. Normalize the native source
    // directory before comparing it with module IDs. The trailing slash keeps
    // sibling directories such as src-other from matching.
    const sourceRoot = normalizePath(path.resolve("src")) + "/";
    const pluginRoot =
        normalizePath(path.resolve("src-electron/electron-assets")) + "/";

    return {
        name: "nova-istanbul",
        // Run after the Vue/TypeScript plugins so Istanbul sees JavaScript,
        // rather than raw .vue markup or TypeScript-only syntax.
        enforce: "post",

        /**
         * Instrument eligible source modules while retaining their
         * original source maps.
         *
         * @param code - Code used by transform.
         * @param id - Stable identifier of the target window, item, or
         * request.
         * @returns Instrument eligible source modules while retaining their
         * original source maps.
         */
        transform(code, id) {
            // Vue exposes parts of an SFC as virtual modules, for example
            // Component.vue?vue&type=script. Keep the query for filtering, but
            // use the real filename as the coverage key shared with Vitest.
            const [modulePath, query] = id.split("?");
            const filename = modulePath ? normalizePath(modulePath) : undefined;

            // Measure application code only, excluding dependencies, tests,
            // Electron entrypoints, and non-executable assets such as styles.
            if (
                !filename ||
                !(
                    filename.startsWith(sourceRoot) ||
                    (filename.startsWith(pluginRoot) &&
                        filename.endsWith(".vue"))
                ) ||
                !/\.(vue|ts|js)$/.test(filename)
            ) {
                return;
            }

            // Skip virtual template/style modules; the SFC's compiled script
            // is the eligible entry when Vue emits a separate script module.
            if (query && !query.includes("type=script")) {
                return;
            }

            // Some SFCs have a wrapper that imports their compiled script.
            // Instrumenting that wrapper as well would create another coverage
            // definition under the same filename and distort the source counts.
            if (
                filename.endsWith(".vue") &&
                !query &&
                /import _sfc_main from/.test(code)
            ) {
                return;
            }

            // Compose all earlier transforms back to the original source. This
            // is what makes a generated JavaScript line point at the correct
            // line inside a Vue <script> block in the final coverage report.
            const sourceMap = this.getCombinedSourcemap();
            const instrumented = instrumenter.instrumentSync(
                code,
                filename,
                // Vite and Istanbul describe the map with different TS types;
                // the cast only bridges those types and does not alter the map.
                sourceMap as unknown as Parameters<
                    typeof instrumenter.instrumentSync
                >[2]
            );

            // Return Istanbul's updated map alongside the injected code so Vite
            // can continue composing maps through bundling. Istanbul also embeds
            // the input map in its coverage data for the reporter to remap later.
            return {
                code: instrumented,
                map: JSON.stringify(instrumenter.lastSourceMap())
            };
        }
    };
}
