import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, writeFile, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { MAX_SOURCE_BANDS } from "../src/constants/image-data";
import {
    isDataImportConfiguration,
    type DataImportConfiguration,
    type DataImportRequest
} from "../src/types/data-import";
import type { ImagePlugins } from "./image-plugins";

const formats = new Set([
    ".npy",
    ".npz",
    ".mat",
    ".h5",
    ".hdf5",
    ".hdf",
    ".csv",
    ".bin",
    ".raw",
    ".dat"
]);

/** Own one import question and regenerate durable descriptors from saved settings. */
export class DataImporter {
    private pending:
        | {
              request: DataImportRequest;
              controller: AbortController;
              resolve: (value: DataImportConfiguration | null) => void;
          }
        | undefined;

    private readonly directory: string;
    private readonly plugins: ImagePlugins;
    private readonly publish: (request: DataImportRequest) => void;

    constructor(
        directory: string,
        plugins: ImagePlugins,
        publish: (request: DataImportRequest) => void
    ) {
        this.directory = directory;
        this.plugins = plugins;
        this.publish = publish;
    }

    /**
     * Decide whether a generic source needs interpretation rather than a
     * native reader.
     *
     * @param file - Local file or path used by this operation.
     * @returns Decide whether a generic source needs interpretation rather
     * than a native reader.
     */
    async needsConfiguration(file: string): Promise<boolean> {
        const extension = path.extname(file).toLowerCase();
        if (!formats.has(extension)) {
            return false;
        }
        if (await this.plugins.hasSpecializedReader(file)) {
            return false;
        }
        if ([".bin", ".raw", ".dat"].includes(extension)) {
            for (const header of [
                file + ".hdr",
                file.slice(0, -extension.length) + ".hdr"
            ]) {
                try {
                    const handle = await open(header, "r");
                    try {
                        const signature = Buffer.alloc(4);
                        await handle.read(signature, 0, 4, 0);
                        if (signature.toString() === "ENVI") {
                            return false;
                        }
                    } finally {
                        await handle.close();
                    }
                } catch {
                    /* Missing headers leave the raw import dialog available. */
                }
            }
        }
        return true;
    }

    /**
     * Ask the renderer for one explicit source interpretation.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns Ask the renderer for one explicit source interpretation.
     */
    request(filePath: string): Promise<DataImportConfiguration | null> {
        if (this.pending) {
            throw new Error("Another data import is being configured.");
        }
        return new Promise(resolve => {
            const request = { id: randomUUID(), filePath };
            this.pending = {
                request,
                controller: new AbortController(),
                resolve
            };
            this.publish(request);
        });
    }

    /**
     * Inspect source headers or validate a bounded preview for the current
     * question.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param options - Operation settings, including any optional limits and
     * callbacks.
     * @param preview - Preview data or whether a bounded preview is requested.
     * @returns Inspected source headers or validate a bounded preview for the
     * current question.
     */
    async inspect(
        id: string,
        options?: unknown,
        preview = false
    ): Promise<unknown> {
        const pending = this.pending;
        if (!pending || pending.request.id !== id) {
            throw new Error("This import request is no longer active.");
        }
        if (
            preview &&
            (!isDataImportConfiguration(options) ||
                path.resolve(options.source) !== pending.request.filePath)
        ) {
            throw new Error("Invalid data import settings.");
        }
        return this.plugins.inspectData(
            pending.request.filePath,
            options,
            pending.controller.signal
        );
    }

    /**
     * Validate a final interpretation before completing the import question.
     *
     * @param id - Stable identifier of the target window, item, or request.
     * @param value - Untrusted or current value to validate or transform.
     */
    async answer(id: string, value: unknown): Promise<void> {
        const pending = this.pending;
        if (!pending || pending.request.id !== id) {
            if (value === null) {
                return;
            }
            throw new Error("This import request is no longer active.");
        }
        if (value !== null) {
            if (
                !isDataImportConfiguration(value) ||
                path.resolve(value.source) !== pending.request.filePath
            ) {
                throw new Error("Invalid data import configuration.");
            }
            await this.inspect(id, value, true);
        }
        if (this.pending !== pending) {
            return;
        }
        this.pending = undefined;
        pending.controller.abort();
        pending.resolve(value as DataImportConfiguration | null);
    }

    /** Release pending dialogs and their Python workers when the window closes. */
    cancel(): void {
        const pending = this.pending;
        this.pending = undefined;
        pending?.controller.abort();
        pending?.resolve(null);
    }

    /**
     * Persist a small descriptor without copying or modifying source data.
     *
     * @param value - Untrusted or current value to validate or transform.
     * @returns Persist a small descriptor without copying or modifying source
     * data.
     */
    async materialize(value: DataImportConfiguration): Promise<string> {
        if (
            !isDataImportConfiguration(value) ||
            !path.isAbsolute(value.source)
        ) {
            throw new Error("Invalid saved data import configuration.");
        }
        const contents = JSON.stringify(value);
        if (Buffer.byteLength(contents, "utf8") > 65536) {
            throw new Error("Data import settings exceed 64 KiB.");
        }
        const digest = createHash("sha256").update(contents).digest("hex");
        await mkdir(this.directory, { recursive: true });
        const file = path.join(this.directory, `${digest}.novaarray`);
        if (
            (await readFile(file, "utf8").catch(() => undefined)) !== contents
        ) {
            const temporary = `${file}.${randomUUID()}.tmp`;
            try {
                await writeFile(temporary, contents, { flag: "wx" });
                await rename(temporary, file);
            } finally {
                await rm(temporary, { force: true });
            }
        }
        return file;
    }

    /**
     * Derive the initial selector position from the configured extra
     * dimension.
     *
     * @param config - Selected source interpretation or plugin configuration.
     * @returns Derive the initial selector position from the configured extra
     * dimension.
     */
    initialBand(config: DataImportConfiguration): number | undefined {
        const axis = config.shape.findIndex(
            (size, dimension) =>
                dimension !== config.rowAxis &&
                dimension !== config.columnAxis &&
                size > 1 &&
                size <= MAX_SOURCE_BANDS
        );
        return axis < 0 ? undefined : config.indices[axis]! + 1;
    }
}
