import { expect, test, vi } from "vitest";
import { mkdtemp, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const decoder = vi.hoisted(() => ({ mode: "header" }));
vi.mock("fflate", () => ({
    UnzipInflate: class {},
    Unzip: class {
        private receive: (file: unknown) => void;
        constructor(receive: (file: unknown) => void) {
            this.receive = receive;
        }
        register() {}
        push(_chunk: Uint8Array, final: boolean) {
            if (final !== (decoder.mode === "final")) {
                return;
            }
            const file = {
                name: "sample.png",
                originalSize:
                    decoder.mode === "header" ? 50 * 1024 ** 3 + 1 : 0,
                ondata: (
                    _error: Error | null,
                    _chunk: Uint8Array,
                    _final: boolean
                ) => {},
                start() {
                    if (decoder.mode === "stream") {
                        // Advertise the decoder's output length without allocating 50 GB.
                        file.ondata(
                            null,
                            { length: 50 * 1024 ** 3 + 1 } as Uint8Array,
                            true
                        );
                    } else {
                        file.ondata(
                            new Error("corrupt compressed data"),
                            new Uint8Array(),
                            true
                        );
                    }
                }
            };
            this.receive(file);
        }
    }
}));
import { extractImages } from "../../../src-electron/image-import";

test.each(["header", "stream", "decoder", "final"])(
    "archive %s failure removes partial extraction",
    async mode => {
        decoder.mode = mode;
        const root = await mkdtemp(path.join(tmpdir(), "nova-archive-limit-"));
        const archive = path.join(root, "source.zip");
        const imports = path.join(root, "imports");
        try {
            await writeFile(archive, "fixture");
            await expect(
                extractImages(archive, imports, new Set(["png"]))
            ).rejects.toThrow(
                ["header", "stream"].includes(mode)
                    ? "50 GB"
                    : "corrupt compressed data"
            );
            expect(await readdir(imports)).toEqual([]);
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    }
);
