import { test, expect, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { abortableProcess } from "../../../src-electron/electron-assets/scientific/abortable-process";

test("cancellable worker preserves normal output and spawn failures", async () => {
    const controller = new AbortController();
    await expect(
        abortableProcess(controller.signal)(
            process.execPath,
            ["-e", "process.stdout.write('ok')"],
            { encoding: "utf8" }
        )
    ).resolves.toEqual({ stdout: "ok" });
    await expect(
        abortableProcess(controller.signal)("/no-such-nova-worker", [], {
            encoding: "utf8"
        })
    ).rejects.toMatchObject({ code: "ENOENT" });
    controller.abort();
    await expect(
        abortableProcess(controller.signal)(process.execPath, [], {
            encoding: "utf8"
        })
    ).rejects.toMatchObject({ name: "AbortError" });
});

test("cancellation waits for exit and force-stops a worker that ignores graceful termination", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-abort-worker-"));
    const file = path.join(directory, "pid");
    const controller = new AbortController();
    const operation = abortableProcess(controller.signal)(
        process.execPath,
        [
            "-e",
            "process.on('SIGTERM',()=>{});require('fs').writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)",
            file
        ],
        { encoding: "utf8", timeout: 20000 }
    );
    const outcome = operation.then(
        () => null,
        error => error as Error
    );
    try {
        await vi.waitFor(() => expect(existsSync(file)).toBe(true), {
            timeout: 5000
        });
        const pid = Number(await readFile(file, "utf8"));
        controller.abort();
        expect((await outcome)?.name).toBe("AbortError");
        expect(() => process.kill(pid, 0)).toThrow();
    } finally {
        controller.abort();
        await outcome;
        await rm(directory, { recursive: true, force: true });
    }
}, 10000);

test("worker progress handles split lines and ignores diagnostics and invalid percentages", async () => {
    const progress = vi.fn();
    const result = await abortableProcess(
        new AbortController().signal,
        progress
    )(
        process.execPath,
        [
            "-e",
            "process.stderr.write('diagnostic\\nNOVA_EXPORT_PROGRESS:20\\nNOVA_EXPORT_PRO');setTimeout(()=>{process.stderr.write('GRESS:80\\nNOVA_EXPORT_PROGRESS:999\\n');process.stdout.write('{}')},30)"
        ],
        { encoding: "utf8" }
    );
    expect(result.stdout).toBe("{}");
    expect(progress.mock.calls).toEqual([[20], [80]]);
});

test("worker supports the independent image-loading progress channel", async () => {
    const progress = vi.fn();
    await abortableProcess(
        new AbortController().signal,
        progress,
        "NOVA_LOAD_PROGRESS:"
    )(
        process.execPath,
        [
            "-e",
            String.raw`process.stderr.write('NOVA_LOAD_PROGRESS:50\nNOVA_EXPORT_PROGRESS:80\n');process.stdout.write('{}')`
        ],
        { encoding: "utf8" }
    );
    expect(progress.mock.calls).toEqual([[50]]);
});
