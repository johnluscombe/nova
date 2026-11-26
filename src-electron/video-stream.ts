import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import path from "node:path";

/** Resolve a single HTTP byte range, including suffix and open-ended requests. */
export function videoByteRange(
    header: string,
    size: number
): { start: number; end: number } | undefined {
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match || (!match[1] && !match[2]) || !size) {
        return;
    }
    const first = match[1] ? Number(match[1]) : undefined;
    const last = match[2] ? Number(match[2]) : undefined;
    if (
        [first, last].some(
            n => n !== undefined && (!Number.isSafeInteger(n) || n < 0)
        )
    ) {
        return;
    }
    const start = first === undefined ? Math.max(0, size - last!) : first;
    const end =
        first === undefined || last === undefined
            ? size - 1
            : Math.min(size - 1, last);
    return start <= end && start < size ? { start, end } : undefined;
}

/** Serve only explicitly opened local media, with byte ranges for seeking and bounded memory. */
export class VideoFiles {
    private files = new Map<string, { path: string; mime: string }>();
    private tokens = new Map<string, string>();

    /** Issue an opaque URL instead of exposing arbitrary local file access to the renderer. */
    register(filePath: string, mime: string): string {
        const resolved = path.resolve(filePath);
        let token = this.tokens.get(resolved);
        if (!token) {
            token = randomUUID();
            this.tokens.set(resolved, token);
        }
        this.files.set(token, { path: resolved, mime });
        return `nova-media://video/${token}`;
    }

    /** Produce GET/HEAD responses and close file streams when playback cancels a request. */
    async respond(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const file =
            url.protocol === "nova-media:" &&
            url.hostname === "video" &&
            !url.search
                ? this.files.get(url.pathname.slice(1))
                : undefined;
        if (!file) {
            return new Response("Video is not available.", { status: 404 });
        }
        if (!["GET", "HEAD"].includes(request.method)) {
            return new Response(null, {
                status: 405,
                headers: { Allow: "GET, HEAD" }
            });
        }
        try {
            const info = await stat(file.path);
            if (!info.isFile()) {
                return new Response(null, { status: 404 });
            }
            const headers = new Headers({
                "Content-Type": file.mime,
                "Accept-Ranges": "bytes",
                "Cache-Control": "no-store",
                "Access-Control-Allow-Origin": "*"
            });
            const rangeHeader = request.headers.get("range");
            const range =
                rangeHeader === null
                    ? undefined
                    : videoByteRange(rangeHeader, info.size);
            if (rangeHeader !== null && !range) {
                headers.set("Content-Range", `bytes */${info.size}`);
                return new Response(null, { status: 416, headers });
            }
            const start = range?.start ?? 0,
                end = range?.end ?? info.size - 1;
            headers.set("Content-Length", String(Math.max(0, end - start + 1)));
            if (range) {
                headers.set(
                    "Content-Range",
                    `bytes ${start}-${end}/${info.size}`
                );
            }
            const body =
                request.method === "HEAD" || !info.size
                    ? null
                    : (Readable.toWeb(
                          createReadStream(file.path, {
                              start,
                              end,
                              signal: request.signal
                          })
                      ) as ReadableStream<Uint8Array>);
            return new Response(body, { status: range ? 206 : 200, headers });
        } catch {
            return new Response("Video file could not be read.", {
                status: 404
            });
        }
    }
}

export const videoFiles = new VideoFiles();
