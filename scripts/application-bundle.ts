/** Optional application bundles use compiled packages checked into Nova Imagery's vendor directory. */
import { cp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Select a build edition explicitly, rejecting typos before packaging starts.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns The selected supported application bundle.
 */
export function applicationBundle(
    value = process.env.NOVA_BUNDLE
): "base" | "nga" {
    if (value === undefined || value === "base") {
        return "base";
    }
    if (value === "nga") {
        return "nga";
    }
    throw new Error(
        `Unknown Nova Imagery bundle: ${value}. Choose base or nga.`
    );
}

/**
 * Locate npm's installed copy of the vendored NGA reader, without accessing
 * sibling repos.
 *
 * @param root - Owning directory used to resolve and constrain local paths.
 * @returns Installed NGA reader package directory.
 */
export function ngaReaderDirectory(root: string): string {
    return path.join(root, "node_modules/@nova/nga-imagery-reader/dist");
}

/**
 * Include reader dependencies only in the NGA edition's private Python
 * runtime.
 *
 * @param root - Owning directory used to resolve and constrain local paths.
 * @param bundle - Bundle used by bundle requirements.
 * @returns Requirement paths needed by the selected application bundle.
 */
export function bundleRequirements(
    root: string,
    bundle = applicationBundle()
): string[] {
    return bundle === "nga"
        ? [path.join(ngaReaderDirectory(root), "requirements.txt")]
        : [];
}

/**
 * Copy optional readers into Packager's app folder, leaving base assets and
 * the vendor package untouched.
 *
 * @param buildPath - Build path used by copy bundled plugins.
 * @param root - Owning directory used to resolve and constrain local paths.
 * @param bundle - Application bundle whose optional readers will be copied.
 * @returns Resolves after the selected readers are copied.
 */
export async function copyBundledPlugins(
    buildPath: string,
    root: string,
    bundle = applicationBundle()
): Promise<void> {
    if (bundle === "base") {
        return;
    }
    const directory = ngaReaderDirectory(root);
    const manifest = JSON.parse(
        await readFile(path.join(directory, "plugin.json"), "utf8")
    );
    if (
        manifest.id !== "nova.nga-imagery-reader" ||
        manifest.apiVersion !== 1
    ) {
        throw new Error(
            "Expected the vendored NGA Imagery Reader API version 1 package."
        );
    }
    const output = path.join(
        buildPath,
        "electron-assets/plugins/nga-imagery-reader"
    );
    await cp(directory, output, {
        recursive: true,
        filter: source =>
            !source.split(path.sep).includes("__pycache__") &&
            !source.endsWith(".pyc")
    });
    // This edition already contains the reader's dependencies in resources/python.
    // Standalone/user-installed copies retain their managed environment defaults.
    await writeFile(
        path.join(output, "plugin.json"),
        JSON.stringify(
            {
                ...manifest,
                parameters: {
                    ...manifest.parameters,
                    python: "auto",
                    managedDependencies: false
                }
            },
            null,
            4
        ) + "\n"
    );
}
