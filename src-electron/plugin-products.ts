import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Track working outputs allocated during one plugin action.
 * Completed products persist like cropped images so saved workspaces can
 * reopen
 * them. Failed or unused allocations are discarded when the action finishes.
 */
export class PluginProductStore {
    private readonly allocations = new Map<string, string>();

    private readonly root: string;

    /**
     * Configure the application-owned product cache.
     *
     * @param root - Absolute directory for generated working products.
     */
    constructor(root: string) {
        this.root = root;
    }

    /**
     * Allocate a new destination without creating the product itself.
     *
     * @param filename - Plain filename including a format suffix.
     * @returns Absolute path inside an isolated output directory.
     */
    async allocate(filename: string): Promise<string> {
        if (
            typeof filename !== "string" ||
            !filename.trim() ||
            filename.length > 200 ||
            filename === "." ||
            filename === ".." ||
            /[\\/<>:"|?*]/.test(filename) ||
            Array.from(filename).some(character => character.charCodeAt(0) < 32)
        ) {
            throw new Error("Generated products require a plain filename.");
        }
        await mkdir(this.root, { recursive: true });
        const directory = await mkdtemp(path.join(this.root, "product-"));
        const destination = path.join(directory, filename);
        this.allocations.set(destination, directory);
        return destination;
    }

    /**
     * Remove allocations that were not returned as completed products.
     *
     * @param completed - Product paths returned by the successful action.
     * @returns Resolves after unused output directories are removed.
     */
    async finish(completed: string[]): Promise<void> {
        const retained = new Set(completed);
        for (const [file, directory] of this.allocations) {
            let keep = false;
            if (retained.has(file)) {
                keep = await stat(file).then(
                    info => info.isFile(),
                    () => false
                );
            }
            if (!keep) {
                await rm(directory, { recursive: true, force: true });
            }
        }
        this.allocations.clear();
    }
}
