import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Write through a sibling temporary file; errors and cancellation leave
 * existing destinations untouched.
 *
 * @param source - Original source product, image, or dataset.
 * @param choose - Callback resolving the selected option.
 * @param write - Write used by save numerical export.
 * @param signal - Optional cancellation signal for pending asynchronous work.
 * @returns Write through a sibling temporary file; errors and cancellation
 * leave existing destinations untouched.
 */
export async function saveNumericalExport(
    source: string,
    choose: () => Promise<string | null>,
    write: (output: string) => Promise<void>,
    signal?: AbortSignal
): Promise<string | null> {
    signal?.throwIfAborted();
    const destination = await choose();
    signal?.throwIfAborted();
    if (!destination) {
        return null;
    }
    const target = path.resolve(
        path.extname(destination) ? destination : `${destination}.npz`
    );
    if (![".npz", ".csv"].includes(path.extname(target).toLowerCase())) {
        throw new Error("Choose a .npz or .csv numerical export file.");
    }

    let same;

    if (process.platform === "win32") {
        same = target.toLowerCase() === path.resolve(source).toLowerCase();
    } else {
        same = target === path.resolve(source);
    }
    if (same) {
        throw new Error(
            "Numerical exports must not replace the source product."
        );
    }
    const sourceInfo = await stat(source);
    const existing = await stat(target).catch(
        (cause: NodeJS.ErrnoException) => {
            if (cause.code !== "ENOENT") {
                throw cause;
            }
            return undefined;
        }
    );
    if (
        existing &&
        existing.dev === sourceInfo.dev &&
        existing.ino === sourceInfo.ino
    ) {
        throw new Error(
            "Numerical exports must not replace the source product."
        );
    }
    const staging = path.join(
        path.dirname(target),
        `.nova-numerical-${randomUUID()}`
    );
    await mkdir(staging, { mode: 0o700 });
    const temporary = path.join(
        staging,
        `values${path.extname(target).toLowerCase()}`
    );
    try {
        signal?.throwIfAborted();
        await write(temporary);
        signal?.throwIfAborted();
        if (!(await stat(temporary)).isFile()) {
            throw new Error(
                "The reader did not produce a numerical export file."
            );
        }
        signal?.throwIfAborted();
        await rename(temporary, target);
        return target;
    } catch (cause) {
        if (signal?.aborted) {
            throw new DOMException("Export cancelled", "AbortError");
        }
        throw cause;
    } finally {
        await rm(staging, {
            recursive: true,
            force: true,
            maxRetries: 3,
            retryDelay: 100
        });
    }
}
