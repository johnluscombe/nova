import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, stat, rm } from "node:fs/promises";
import path from "node:path";
import type { PluginProcessingChain } from "@nova/plugin-sdk";
import { validateProcessingChain } from "../src/types/processing-chain";

/** Persist product-to-chain associations independently of open windows. */
export class ProcessingChains {
    private readonly root: string;

    constructor(root: string) {
        this.root = root;
    }

    /**
     * Resolve a product path to a profile-local registry entry.
     *
     * @param file - Local file or path used by this operation.
     * @returns Resolved a product path to a profile-local registry entry.
     */
    private entry(file: string): string {
        const normalized = path.resolve(file);

        let key;

        if (process.platform === "win32") {
            key = normalized.toLowerCase();
        } else {
            key = normalized;
        }
        return path.join(
            this.root,
            `${createHash("sha256").update(key).digest("hex")}.json`
        );
    }

    /**
     * Atomically persist a JSON registry entry.
     *
     * @param file - Local file or path used by this operation.
     * @param value - Untrusted or current value to validate or transform.
     */
    private async write(file: string, value: unknown): Promise<void> {
        await mkdir(this.root, { recursive: true });
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporary, JSON.stringify(value));
            await rename(temporary, file);
        } finally {
            await rm(temporary, { force: true });
        }
    }

    /**
     * Associate every stage and final product with one stored chain.
     *
     * @param chain - Chain used by register.
     */
    async register(chain: PluginProcessingChain): Promise<void> {
        const validated = validateProcessingChain(chain);
        const id = `${randomUUID()}.chain.json`;
        await this.write(path.join(this.root, id), validated);
        for (const product of validated.products) {
            const info = await stat(product.path);
            await this.write(this.entry(product.path), {
                id,
                source: product.path,
                size: info.size,
                modified: info.mtimeMs
            });
        }
    }

    /**
     * Restore a chain for an opened product, including a saved copy.
     *
     * @param file - Local file or path used by this operation.
     * @returns Restored a chain for an opened product, including a saved copy.
     */
    async read(file: string): Promise<PluginProcessingChain | undefined> {
        try {
            if ((await stat(this.entry(file))).size > 4096) {
                return undefined;
            }
            const record = JSON.parse(await readFile(this.entry(file), "utf8"));
            const info = await stat(file);
            if (
                !info.isFile() ||
                info.size !== record.size ||
                info.mtimeMs !== record.modified
            ) {
                return undefined;
            }
            if (
                typeof record.id !== "string" ||
                !/^[a-f0-9-]+\.chain\.json$/.test(record.id) ||
                typeof record.source !== "string"
            ) {
                return undefined;
            }
            const stored = path.join(this.root, record.id);
            if ((await stat(stored)).size > 12_000_000) {
                return undefined;
            }
            const chain = validateProcessingChain(
                JSON.parse(await readFile(stored, "utf8"))
            );
            if (
                !chain.products.some(product => product.path === record.source)
            ) {
                return undefined;
            }
            return {
                ...chain,
                products: chain.products.map(product => {
                    if (
                        product.path === record.source &&
                        record.mapToCopy !== false
                    ) {
                        return { ...product, path: file };
                    }
                    return product;
                })
            };
        } catch {
            // Missing or corrupt optional history must never prevent image opening.
            return undefined;
        }
    }

    /**
     * Keep a saved copy associated with its source's processing history.
     *
     * @param source - Original source product, image, or dataset.
     * @param destination - Local destination path for the generated output.
     */
    async copy(source: string, destination: string): Promise<void> {
        if (!(await this.read(source))) {
            await rm(this.entry(destination), { force: true });
            return;
        }
        const record = JSON.parse(await readFile(this.entry(source), "utf8"));
        const info = await stat(destination);
        await this.write(this.entry(destination), {
            ...record,
            mapToCopy:
                record.mapToCopy !== false &&
                path.extname(source).toLowerCase() ===
                    path.extname(destination).toLowerCase(),
            size: info.size,
            modified: info.mtimeMs
        });
    }
}
