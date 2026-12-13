import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Unzip, UnzipInflate } from "fflate";
import type { MetadataAttachment } from "@nova/plugin-sdk";
import { MAX_METADATA_FILES_PER_IMAGE } from "../src/constants/import-limits";
import { enviExtensions } from "./image-save";

/** Bound archive bookkeeping independently of uncompressed byte limits. */
const MAX_ARCHIVE_ENTRIES = 10000;

const maxJsonBytes = 5 * 1024 * 1024;
const maxArchiveBytes = 50 * 1024 ** 3;

/**
 * Read a size-limited JSON attachment, retaining parse failures as
 * attachment errors.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @returns A size-limited JSON attachment, retaining parse failures as
 * attachment errors.
 */
export async function readMetadata(
    filePath: string
): Promise<MetadataAttachment> {
    const result: MetadataAttachment = {
        path: filePath,
        name: path.basename(filePath)
    };

    try {
        if (path.extname(filePath).toLowerCase() !== ".json") {
            throw new Error("Metadata must be a JSON file.");
        }

        if ((await stat(filePath)).size > maxJsonBytes) {
            throw new Error("JSON metadata exceeds 5 MB.");
        }

        result.data = JSON.parse(
            (await readFile(filePath, "utf8")).replace(/^\uFEFF/, "")
        );
    } catch (cause) {
        result.error = cause instanceof Error ? cause.message : String(cause);
    }

    return result;
}

/**
 * Normalize a vendor filename for matching image products to metadata
 * sidecars.
 *
 * @param file - Local file or path used by this operation.
 * @returns Normalized a vendor filename for matching image products to
 * metadata sidecars.
 */
function stem(file: string) {
    return path
        .basename(file)
        .toLowerCase()
        .replace(/\.[^.]+$/, "")
        .replace(
            /(?:[._-](?:cphd|sicd|sidd|tiff?|nitf|ntf|metadata|meta|catalog|extended|stac|gec|grd))+$/g,
            ""
        );
}

/**
 * Search nested metadata for a reference to the image basename without
 * recursive traversal.
 *
 * @param data - Original payload or numerical data before display conversion.
 * @param basename - Basename used by references image.
 * @returns Search nested metadata for a reference to the image basename
 * without recursive traversal.
 */
function referencesImage(data: unknown, basename: string): boolean {
    // Iterative traversal also handles deeply nested vendor metadata safely.
    const pending = [data];

    while (pending.length) {
        const value = pending.pop();

        if (typeof value === "string") {
            const name = value
                .split(/[?#]/)[0]!
                .replaceAll("\\", "/")
                .split("/")
                .at(-1)
                ?.toLowerCase();

            if (name === basename.toLowerCase()) {
                return true;
            }
        } else if (value && typeof value === "object") {
            for (const child of Object.values(value)) {
                pending.push(child);
            }
        }
    }

    return false;
}

/**
 * Associate sidecars by filename, explicit image references, or an
 * unambiguous sibling.
 *
 * @param image - Source image information and its current viewing state.
 * @param attachments - Metadata documents attached to the source.
 * @returns Associate sidecars by filename, explicit image references, or an
 * unambiguous sibling.
 */
export function matchMetadata(
    image: string,
    attachments: MetadataAttachment[]
): MetadataAttachment[] {
    if (attachments.length === 1) {
        return attachments;
    }

    const matched = attachments.filter(
        item =>
            stem(item.path) === stem(image) ||
            referencesImage(item.data, path.basename(image))
    );

    if (matched.length) {
        return matched;
    }

    const siblings = attachments.filter(
        item => path.dirname(item.path) === path.dirname(image)
    );

    return siblings.length === 1 ? siblings : [];
}

/**
 * Validate a ZIP member path before resolving it inside the import
 * directory.
 *
 * @param name - Display name or stable key used to identify the target.
 * @returns Validated a ZIP member path before resolving it inside the import
 * directory.
 */
function safeEntry(name: string): string {
    const normalized = name.replaceAll("\\", "/");

    if (
        normalized.startsWith("/") ||
        normalized.includes(":") ||
        normalized.includes("\0") ||
        normalized.split("/").some(part => part === "..")
    ) {
        throw new Error(`Unsafe ZIP entry: ${name}`);
    }

    return normalized;
}

/**
 * Stream supported images and JSON sidecars into a durable import folder,
 * enforcing archive limits.
 *
 * @param archive - Local archive containing the imported product files.
 * @param importsDirectory - Host-owned directory for extracted product files.
 * @param extensions - Extensions used by extract images.
 * @param filenamePrefixes - Filename prefixes used by extract images.
 * @param filenames - Filenames used by extract images.
 * @returns Stream supported images and JSON sidecars into a durable import
 * folder, enforcing archive limits.
 */
export async function extractImages(
    archive: string,
    importsDirectory: string,
    extensions: Set<string>,
    filenamePrefixes: string[] = [],
    filenames: string[] = []
): Promise<string[]> {
    const destination = path.join(importsDirectory, randomUUID());

    await mkdir(destination, { recursive: true });

    const files: string[] = [];
    let total = 0;
    let entries = 0;
    let failure: unknown;
    let writes = Promise.resolve();
    const handles = new Set<Awaited<ReturnType<typeof open>>>();
    const unzip = new Unzip(file => {
        try {
            if (++entries > MAX_ARCHIVE_ENTRIES) {
                throw new Error("ZIP contains more than 10,000 entries.");
            }

            const name = safeEntry(file.name);

            if (
                name.endsWith("/") ||
                name.startsWith("__MACOSX/") ||
                path.basename(name).startsWith("._")
            ) {
                return;
            }

            const extension = path.extname(name).slice(1).toLowerCase();

            if (
                extension !== "json" &&
                !extensions.has(extension) &&
                !filenames.some(
                    filename =>
                        filename.toLowerCase() ===
                        path.basename(name).toLowerCase()
                ) &&
                !filenamePrefixes.some(prefix =>
                    path
                        .basename(name)
                        .toLowerCase()
                        .startsWith(prefix.toLowerCase())
                ) &&
                !(
                    filenamePrefixes.length &&
                    /^TRL-(?:ALPSR|ALOS2)/i.test(path.basename(name))
                ) &&
                !(extensions.has("hdr") && extension === "") &&
                !(extensions.has("safe") && extension === "xml") &&
                !(
                    extension === "xml" &&
                    filenames.some(
                        filename => filename.toLowerCase() === "product.xml"
                    )
                )
            ) {
                return;
            }

            if (
                file.originalSize &&
                file.originalSize + total > maxArchiveBytes
            ) {
                throw new Error("ZIP contents exceed 50 GB.");
            }

            const output = path.join(destination, name);

            files.push(output);

            // One promise chain provides ordered writes, propagates disk errors,
            // and lets the input stream apply backpressure after each chunk.
            let handle: Awaited<ReturnType<typeof open>> | undefined;

            /**
             * Lazily open an archive output file after creating its parent
             * directories.
             *
             * @returns Lazily open an archive output file after creating its
             * parent directories.
             */
            const ready = async () => {
                if (!handle) {
                    await mkdir(path.dirname(output), { recursive: true });
                    handle = await open(output, "wx");
                    handles.add(handle);
                }

                return handle;
            };

            file.ondata = (error, chunk, final) => {
                if (error) {
                    failure = error;

                    return;
                }

                total += chunk.length;

                if (total > maxArchiveBytes) {
                    failure = new Error("ZIP contents exceed 50 GB.");

                    return;
                }

                const data = Buffer.from(chunk);

                writes = writes.then(async () => {
                    const target = await ready();

                    try {
                        if (data.length) {
                            await target.writeFile(data);
                        }
                    } finally {
                        if (final) {
                            await target.close();
                            handles.delete(target);
                        }
                    }
                });
            };
            file.start();
        } catch (cause) {
            failure = cause;
        }
    });

    unzip.register(UnzipInflate);

    try {
        for await (const chunk of createReadStream(archive, {
            highWaterMark: 64 * 1024
        })) {
            unzip.push(new Uint8Array(chunk as Buffer), false);
            await writes;

            if (failure) {
                throw failure;
            }
        }

        unzip.push(new Uint8Array(), true);
        await writes;

        if (failure) {
            throw failure;
        }

        if (!files.length) {
            await rm(destination, { recursive: true, force: true });
        }

        return files;
    } catch (cause) {
        await writes.catch(() => undefined);
        await Promise.allSettled([...handles].map(handle => handle.close()));
        await rm(destination, { recursive: true, force: true });

        throw cause;
    }
}

/**
 * Expand selected files and ZIP archives into images with their matching
 * metadata attachments.
 *
 * @param paths - Local source paths selected for this operation.
 * @param importsDirectory - Host-owned directory for extracted product files.
 * @param extensions - Extensions used by prepare import.
 * @param filenamePrefixes - Filename prefixes used by prepare import.
 * @param filenames - Filenames used by prepare import.
 * @param referencedFiles - Referenced files used by prepare import.
 * @returns Expand selected files and ZIP archives into images with their
 * matching metadata attachments.
 */
export async function prepareImport(
    paths: string[],
    importsDirectory: string,
    extensions: Set<string>,
    filenamePrefixes: string[] = [],
    filenames: string[] = [],
    referencedFiles?: (files: string[]) => Promise<ReadonlySet<string>>
) {
    const files: string[] = [];
    const errors: string[] = [];

    for (const file of paths) {
        try {
            if (path.extname(file).toLowerCase() === ".zip") {
                files.push(
                    ...(await extractImages(
                        file,
                        importsDirectory,
                        extensions,
                        filenamePrefixes,
                        filenames
                    ))
                );
            } else {
                files.push(file);
            }
        } catch (cause) {
            errors.push(
                `${path.basename(file)}: ${cause instanceof Error ? cause.message : String(cause)}`
            );
        }
    }

    const unique = [...new Set(files.map(file => path.resolve(file)))];

    if (
        unique.filter(file => path.extname(file).toLowerCase() === ".json")
            .length > MAX_METADATA_FILES_PER_IMAGE
    ) {
        throw new Error(
            `Import at most ${MAX_METADATA_FILES_PER_IMAGE} JSON metadata files at a time.`
        );
    }

    const attachments = await Promise.all(
        unique
            .filter(file => path.extname(file).toLowerCase() === ".json")
            .map(readMetadata)
    );
    let companionFiles;

    if (referencedFiles) {
        companionFiles = await referencedFiles(unique);
    } else {
        companionFiles = new Set<string>();
    }
    const images = unique.filter(file => {
        if (companionFiles.has(file)) {
            return false;
        }
        if (
            filenames.some(
                name => name.toLowerCase() === path.basename(file).toLowerCase()
            ) ||
            filenamePrefixes.some(prefix =>
                path
                    .basename(file)
                    .toLowerCase()
                    .startsWith(prefix.toLowerCase())
            )
        ) {
            return true;
        }
        if (!extensions.has(path.extname(file).slice(1).toLowerCase())) {
            return false;
        }
        // ENVI headers own their paired binaries; keep the payload in the archive
        // extraction but open each header only once.
        return !(
            extensions.has("hdr") &&
            enviExtensions.has(path.extname(file).toLowerCase()) &&
            path.extname(file).toLowerCase() !== ".hdr" &&
            unique.some(
                header =>
                    path.extname(header).toLowerCase() === ".hdr" &&
                    (header.slice(0, -4).toLowerCase() === file.toLowerCase() ||
                        header.slice(0, -4).toLowerCase() ===
                            file
                                .slice(0, -path.extname(file).length)
                                .toLowerCase())
            )
        );
    });
    const matched = new Set<string>();
    const entries = images.map(filePath => {
        const metadata = matchMetadata(filePath, attachments);

        metadata.forEach(item => matched.add(item.path));

        return { filePath, metadata };
    });

    for (const attachment of attachments) {
        if (attachment.error) {
            errors.push(`${attachment.name}: ${attachment.error}`);
        } else if (!matched.has(attachment.path)) {
            errors.push(
                `No image match for ${attachment.name}. Use Attach Metadata to associate it manually.`
            );
        }
    }

    if (!images.length) {
        errors.push(
            attachments.length
                ? "No supported images found. Use Attach Metadata to add JSON to an existing image."
                : "No supported images found. Install a plugin for this file type, then restart Nova Imagery."
        );
    }

    return { entries, errors };
}
