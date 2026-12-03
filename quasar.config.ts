import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    applicationBundle,
    copyBundledPlugins
} from "./scripts/application-bundle";
import { preparePythonRuntime } from "./scripts/prepare-python-runtime";
import { defineConfig } from "#q-app";
import { coverageInstrumentation } from "./tests/coverage/instrumentation";
import { build as buildVite } from "vite";

/** Build the offline manual before Quasar copies Electron's bundled assets. */
async function buildManual() {
    await buildVite({ configFile: "manual/vite.config.ts" });
}

const projectRoot = fileURLToPath(new URL("./", import.meta.url));
const bundle = applicationBundle();

export default defineConfig(() => ({
    css: ["app.scss"],
    extras: ["roboto-font", "material-icons"],
    build: {
        beforeDev: buildManual,
        beforeBuild: buildManual,
        typescript: { strict: true, vueShim: true },
        vueRouterMode: "hash",
        extendViteConf(config) {
            if (process.env.NOVA_COVERAGE === "1") {
                config.plugins ??= [];
                config.plugins.push(coverageInstrumentation());
                config.build ??= {};
                config.build.sourcemap = true;
            }
        }
    },
    electron: {
        preloadScripts: ["electron-preload"],
        inspectPort: 5858,
        bundler: "packager",
        beforePackaging: async () => {
            await preparePythonRuntime();
        },
        packager: {
            icon: "src-electron/electron-assets/icons/nova",
            asar: false,
            afterCopy: [
                async ({
                    platform,
                    arch,
                    buildPath
                }: {
                    platform: string;
                    arch: string;
                    buildPath: string;
                }) => {
                    if (
                        platform !== process.platform ||
                        arch !== process.arch
                    ) {
                        throw new Error(
                            "Scientific Python packages must be built on the target OS and architecture; cross-packaging is not supported."
                        );
                    }
                    await copyBundledPlugins(buildPath, projectRoot, bundle);
                }
            ],
            extraResource: [path.resolve(".runtime/python")]
        },
        builder: {
            appId: "nova",
            asar: false,
            extraResources: [{ from: ".runtime/python", to: "python" }],
            mac: { icon: "src-electron/electron-assets/icons/nova.icns" },
            win: { icon: "src-electron/electron-assets/icons/nova.ico" },
            linux: { icon: "src-electron/electron-assets/icons/nova.png" }
        }
    }
}));
