import { test, expect } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VideoFiles, videoByteRange } from "../../../src-electron/video-stream";
import plugin from "../../../src-electron/electron-assets/plugins/video/index";

test("video byte ranges handle seeking, suffixes, clipping and invalid requests", () => {
    expect(videoByteRange("bytes=2-5", 10)).toEqual({ start: 2, end: 5 });
    expect(videoByteRange("bytes=7-", 10)).toEqual({ start: 7, end: 9 });
    expect(videoByteRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(videoByteRange("bytes=-30", 10)).toEqual({ start: 0, end: 9 });
    expect(videoByteRange("bytes=2-100", 10)).toEqual({ start: 2, end: 9 });
    for (const header of [
        "bytes=-0",
        "bytes=10-",
        "bytes=5-2",
        "bytes=-",
        "bytes=0-1,3-4",
        "items=0-1",
        "bytes=999999999999999999-",
        "bytes=0--1"
    ]) {
        expect(videoByteRange(header, 10)).toBeUndefined();
    }
    expect(videoByteRange("bytes=0-", 0)).toBeUndefined();
});

test("local video streaming only serves authorized paths and supports ranges and HEAD", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-video-"));
    try {
        const file = path.join(directory, "sample.webm");
        await writeFile(file, "0123456789");
        const files = new VideoFiles();
        const url = files.register(file, "video/webm");
        expect(files.register(file, "video/webm")).toBe(url);
        expect(url).not.toContain(file);
        const complete = await files.respond(new Request(url));
        expect(complete.status).toBe(200);
        expect(complete.headers.get("Content-Type")).toBe("video/webm");
        expect(await complete.text()).toBe("0123456789");
        const partial = await files.respond(
            new Request(url, { headers: { Range: "bytes=2-5" } })
        );
        expect(partial.status).toBe(206);
        expect(partial.headers.get("Content-Range")).toBe("bytes 2-5/10");
        expect(await partial.text()).toBe("2345");
        const head = await files.respond(new Request(url, { method: "HEAD" }));
        expect(head.headers.get("Content-Length")).toBe("10");
        expect(await head.text()).toBe("");
        const invalid = await files.respond(
            new Request(url, { headers: { Range: "bytes=99-" } })
        );
        expect(invalid.status).toBe(416);
        expect(invalid.headers.get("Content-Range")).toBe("bytes */10");
        expect(
            (
                await files.respond(
                    new Request("nova-media://video/../../etc/passwd")
                )
            ).status
        ).toBe(404);
        expect(
            (await files.respond(new Request(url, { method: "POST" }))).status
        ).toBe(405);
        await rm(file);
        expect((await files.respond(new Request(url))).status).toBe(404);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("video plugin reads only recognizable container headers and rejects unsupported sources", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-video-plugin-"));
    try {
        for (const [extension, signature, mime] of [
            ["mp4", "0000001866747970", "video/mp4"],
            ["webm", "1a45dfa3", "video/webm"],
            ["ogv", "4f676753", "video/ogg"],
            ["mov", "0000001866747970", "video/quicktime"],
            ["mkv", "1a45dfa3", "video/x-matroska"]
        ]) {
            const file = path.join(directory, `sample.${extension}`);
            await writeFile(
                file,
                Buffer.concat([
                    Buffer.from(signature!, "hex"),
                    Buffer.alloc(80)
                ])
            );
            const result = await plugin.open(file);
            expect(result.media).toEqual({ kind: "video", mimeType: mime });
            expect(result.supportsCrop).toBe(false);
        }
        const corrupt = path.join(directory, "bad.mp4");
        await writeFile(corrupt, "this is not a movie, despite the extension");
        await expect(plugin.open(corrupt)).rejects.toThrow(/recognizable/);
        await expect(
            plugin.open(path.join(directory, "video.avi"))
        ).rejects.toThrow(/Unsupported/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
