import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Unzip, UnzipInflate } from "fflate";
import { enviExtensions } from "./image-save";
import type { MetadataAttachment } from "../src/types/metadata";

const maxJsonBytes = 5 * 1024 * 1024;
const maxArchiveBytes = 50 * 1024 ** 3;

/** Read only the XML header to group native RADARSAT companions during import. */
async function radarsatProductRoot(file: string): Promise<string | undefined> {
    let source: Awaited<ReturnType<typeof open>> | undefined;
    try {
        source = await open(file, "r");
        const buffer = Buffer.alloc(65536);
        const { bytesRead } = await source.read(buffer, 0, buffer.length, 0);
        const header = buffer.toString("utf8", 0, bytesRead);
        if (
            !/<(?:\w+:)?product\b/i.test(header) ||
            !/xmlns[^=]*=\s*["'][^"']*\/(?:rs2|rcm)(?:[/"'])/i.test(header)
        ) {
            return undefined;
        }
        return path.basename(path.dirname(file)).toLowerCase() === "metadata"
            ? path.dirname(path.dirname(file))
            : path.dirname(file);
    } catch {
        // The decoder reports an unreadable or invalid selected XML per image.
        return undefined;
    } finally {
        await source?.close();
    }
}

/** Identify annotation-owned polarimetric rasters to keep ZIP products in one widget. */
async function uavsarReferences(files: string[]): Promise<Set<string>> {
    const referenced = new Set<string>();
    for (const file of files.filter(
        file => path.extname(file).toLowerCase() === ".ann"
    )) {
        if ((await stat(file)).size > maxJsonBytes) {
            continue;
        }
        const text = await readFile(file, "utf8");
        for (const line of text.split(/\r?\n/)) {
            const match = line
                .split(";", 1)[0]!
                .match(
                    /^\s*(?:slc(?:HH|HV|VH|VV)|(?:mlc|grd)(?:HHHH|HVHV|VVVV|HHHV|HHVV|HVVV))\s*(?:\([^)]*\))?\s*=\s*(.*?)\s*$/i
                );
            if (!match) {
                continue;
            }
            const name = match[1]!.replace(/^["']|["']$/g, "");
            if (path.isAbsolute(name) || /[:\\]/.test(name)) {
                continue;
            }
            const resolved = path.resolve(path.dirname(file), name);
            const relative = path.relative(path.dirname(file), resolved);
            if (
                relative !== ".." &&
                !relative.startsWith(`..${path.sep}`) &&
                !path.isAbsolute(relative)
            ) {
                referenced.add(resolved);
            }
        }
    }
    return referenced;
}

/**
 * Read a size-limited JSON attachment, retaining parse failures as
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
            if (++entries > 10000) {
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
 */
export async function prepareImport(
    paths: string[],
    importsDirectory: string,
    extensions: Set<string>,
    filenamePrefixes: string[] = [],
    filenames: string[] = []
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
                files.push(
                    extensions.has("safe") &&
                        path.extname(file).toLowerCase() === ".safe" &&
                        (await stat(file)).isDirectory()
                        ? path.join(file, "manifest.safe")
                        : file
                );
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
            .length > 32
    ) {
        throw new Error("Import at most 32 JSON metadata files at a time.");
    }

    const attachments = await Promise.all(
        unique
            .filter(file => path.extname(file).toLowerCase() === ".json")
            .map(readMetadata)
    );
    const safeRoots = extensions.has("safe")
        ? unique
              .filter(
                  file => path.basename(file).toLowerCase() === "manifest.safe"
              )
              .map(file => path.dirname(file))
        : [];
    const uavsarFiles = extensions.has("ann")
        ? await uavsarReferences(unique)
        : new Set<string>();
    // Each CEOS product owns its leader, volume, trailer and polarization images.
    const ceos = new Map<string, string>();
    const ceosKey = (file: string) =>
        path
            .join(
                path.dirname(file),
                path
                    .basename(file)
                    .replace(/^(?:VOL-|LED-|IMG-(?:HH|HV|VH|VV)-)/i, "")
            )
            .toLowerCase();
    for (const file of unique) {
        if (
            /^(?:VOL-|LED-|IMG-(?:HH|HV|VH|VV)-)(?:ALPSR|ALOS2)/i.test(
                path.basename(file)
            ) &&
            filenamePrefixes.some(prefix =>
                path
                    .basename(file)
                    .toLowerCase()
                    .startsWith(prefix.toLowerCase())
            )
        ) {
            const key = ceosKey(file);
            const rank = (value: string) =>
                /^LED-/i.test(path.basename(value))
                    ? 2
                    : /^VOL-/i.test(path.basename(value))
                      ? 1
                      : 0;
            if (!ceos.has(key) || rank(file) > rank(ceos.get(key)!)) {
                ceos.set(key, file);
            }
        }
    }
    // TerraSAR-X product XML owns its COSAR/GeoTIFF measurements.
    const sscRoots = filenamePrefixes.some(prefix =>
        /^(?:TSX1|TDX1)_SAR__(?:SSC|MGD|GEC|EEC)$/i.test(prefix)
    )
        ? unique
              .filter(file =>
                  /^(?:TSX1|TDX1)_SAR__(?:SSC|MGD|GEC|EEC).*\.xml$/i.test(
                      path.basename(file)
                  )
              )
              .map(file => path.join(path.dirname(file), "IMAGEDATA"))
        : [];
    // Native RADARSAT product.xml owns its TIFF/NITF measurements.
    const radarRoots: string[] = [];
    if (filenames.some(name => name.toLowerCase() === "product.xml")) {
        for (const file of unique.filter(
            file => path.basename(file).toLowerCase() === "product.xml"
        )) {
            const root = await radarsatProductRoot(file);
            if (root) {
                radarRoots.push(root);
            }
        }
    }
    const images = unique.filter(file => {
        if (
            [".tif", ".tiff", ".nitf", ".ntf"].includes(
                path.extname(file).toLowerCase()
            ) &&
            radarRoots.some(root => {
                const relative = path.relative(root, file);
                return (
                    relative !== ".." &&
                    !relative.startsWith(`..${path.sep}`) &&
                    !path.isAbsolute(relative)
                );
            })
        ) {
            return false;
        }
        if (
            filenames.some(
                name => name.toLowerCase() === path.basename(file).toLowerCase()
            )
        ) {
            return true;
        }

        if (
            [".cos", ".cosar", ".tif", ".tiff"].includes(
                path.extname(file).toLowerCase()
            ) &&
            sscRoots.some(root => {
                const relative = path.relative(root, file);
                return (
                    relative !== ".." &&
                    !relative.startsWith(`..${path.sep}`) &&
                    !path.isAbsolute(relative)
                );
            })
        ) {
            return false;
        }

        if (ceos.has(ceosKey(file))) {
            return ceos.get(ceosKey(file)) === file;
        }
        if (
            filenamePrefixes.some(prefix =>
                path
                    .basename(file)
                    .toLowerCase()
                    .startsWith(prefix.toLowerCase())
            )
        ) {
            return true;
        }
        if (uavsarFiles.has(file)) {
            return false;
        }
        if (!extensions.has(path.extname(file).slice(1).toLowerCase())) {
            return false;
        }
        return (
            !(
                extensions.has("hdr") &&
                enviExtensions.has(path.extname(file).toLowerCase()) &&
                path.extname(file).toLowerCase() !== ".hdr" &&
                unique.some(
                    header =>
                        path.extname(header).toLowerCase() === ".hdr" &&
                        (header.slice(0, -4).toLowerCase() ===
                            file.toLowerCase() ||
                            header.slice(0, -4).toLowerCase() ===
                                file
                                    .slice(0, -path.extname(file).length)
                                    .toLowerCase())
                )
            ) &&
            (path.basename(file).toLowerCase() === "manifest.safe" ||
                !safeRoots.some(root => {
                    const relative = path.relative(root, file);
                    return (
                        relative !== ".." &&
                        !relative.startsWith(`..${path.sep}`) &&
                        !path.isAbsolute(relative)
                    );
                }))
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
                : "No supported images found. Install a plugin for this file type, then restart Nova."
        );
    }

    return { entries, errors };
}
