import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
    createFromBuffer: vi.fn(),
    createFromDataURL: vi.fn(),
    load: vi.fn(),
    execute: vi.fn(),
    destroy: vi.fn(),
    window: vi.fn()
}));
vi.mock("electron", () => ({
    nativeImage: {
        createFromBuffer: mocks.createFromBuffer,
        createFromDataURL: mocks.createFromDataURL
    },
    BrowserWindow: class {
        webContents = { executeJavaScript: mocks.execute };
        loadURL = mocks.load;
        destroy = mocks.destroy;
        constructor(options: unknown) {
            mocks.window(options);
        }
    }
}));
import { decodeStandardImage } from "../../../src-electron/electron-assets/standard-image";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.load.mockResolvedValue(undefined);
    mocks.execute.mockResolvedValue("data:image/png;base64,eA==");
    mocks.createFromBuffer.mockReturnValue({ isEmpty: () => false });
    mocks.createFromDataURL.mockReturnValue({ isEmpty: () => false });
});
afterEach(() => vi.useRealTimers());

test("unsupported vector and unknown inputs never invoke a decoder", async () => {
    for (const source of ["source.svg", "source.xyz"]) {
        await expect(
            decodeStandardImage(source, Buffer.from("x"))
        ).rejects.toThrow("Unsupported raster");
    }
    expect(mocks.window).not.toHaveBeenCalled();
});

test("PNG and JPEG use native bytes, including a source read from disk", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-decode-"));
    try {
        const source = path.join(directory, "source.JPG");
        await writeFile(source, "source bytes");
        const result = await decodeStandardImage(source);
        expect(result.isEmpty()).toBe(false);
        expect(mocks.createFromBuffer).toHaveBeenCalledWith(
            Buffer.from("source bytes")
        );
        mocks.createFromBuffer.mockReturnValueOnce({ isEmpty: () => true });
        await expect(
            decodeStandardImage("bad.png", Buffer.from("invalid"))
        ).rejects.toThrow("Unable to decode");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("Chromium decoding stays hidden and sandboxed and closes after success", async () => {
    const result = await decodeStandardImage(
        "source.webp",
        Buffer.from("<script>source</script>")
    );
    expect(result.isEmpty()).toBe(false);
    expect(mocks.window).toHaveBeenCalledWith(
        expect.objectContaining({
            show: false,
            webPreferences: {
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                backgroundThrottling: false
            }
        })
    );
    expect(mocks.load).toHaveBeenCalledWith(
        expect.stringContaining("default-src 'none'")
    );
    const script = mocks.execute.mock.calls[0]![0] as string;
    expect(script).not.toContain("<script>source</script>");
    expect(script).toContain(
        Buffer.from("<script>source</script>").toString("base64")
    );
    expect(mocks.createFromDataURL).toHaveBeenCalledWith(
        "data:image/png;base64,eA=="
    );
    expect(mocks.destroy).toHaveBeenCalledOnce();
});

test("failed decoding and invalid output still destroy the hidden window", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("Malformed WebP"));
    await expect(
        decodeStandardImage("source.webp", Buffer.from("bad"))
    ).rejects.toThrow("Malformed WebP");
    expect(mocks.destroy).toHaveBeenCalledOnce();
    mocks.createFromDataURL.mockReturnValueOnce({ isEmpty: () => true });
    await expect(
        decodeStandardImage("source.avif", Buffer.from("bad"))
    ).rejects.toThrow("Unable to decode");
    expect(mocks.destroy).toHaveBeenCalledTimes(2);
});

test("oversized inputs and a stalled codec are bounded", async () => {
    await expect(
        decodeStandardImage("source.gif", Buffer.alloc(128 * 1024 * 1024 + 1))
    ).rejects.toThrow("under 128 MB");
    expect(mocks.window).not.toHaveBeenCalled();
    vi.useFakeTimers();
    mocks.execute.mockImplementationOnce(() => new Promise(() => {}));
    const result = expect(
        decodeStandardImage("source.gif", Buffer.from("gif"))
    ).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(30000);
    await result;
    expect(mocks.destroy).toHaveBeenCalledOnce();
});
