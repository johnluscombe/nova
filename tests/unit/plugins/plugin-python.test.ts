import { existsSync } from "node:fs";
import {
    mkdtemp,
    writeFile,
    rm,
    readdir,
    realpath,
    mkdir,
    chmod
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { test, expect, vi } from "vitest";
import { PluginPythonService } from "../../../src-electron/plugin-python";

const python =
    process.env.NOVA_TEST_PYTHON ??
    path.resolve(
        ".runtime/python",
        process.platform === "win32" ? "python.exe" : "bin/python3"
    );

// Real venv/ensurepip work is slower on shared CI runners, particularly under coverage.
test.skipIf(!existsSync(python))(
    "plugin environments are isolated, cached, and safe for concurrent first use",
    async () => {
        const directory = await realpath(
            await mkdtemp(path.join(tmpdir(), "nova plugin python "))
        );
        try {
            const environments = path.join(directory, "environments");
            await writeFile(
                path.join(directory, "requirements.txt"),
                "# Plugin requirements are empty; host schema support remains required\n"
            );
            await writeFile(
                path.join(directory, "worker.py"),
                "import sys,json,importlib.util\nprint(json.dumps({'prefix':sys.prefix,'numpy':importlib.util.find_spec('numpy') is not None,'pydantic':importlib.util.find_spec('pydantic') is not None,'args':sys.argv[1:]}))\n"
            );
            const api = new PluginPythonService(environments).forPlugin(
                "test.python",
                directory,
                { python }
            );
            const shared = await api.resolve();
            expect(shared.executable).toBe(python);
            expect(shared.env.PYTHONPATH).toBeUndefined();
            const options = { requirements: "requirements.txt" };
            const [first, second] = await Promise.all([
                api.resolve(options),
                api.resolve(options)
            ]);
            expect(first.executable).toBe(second.executable);
            expect(first.executable.startsWith(environments)).toBe(true);
            const result = JSON.parse(
                (
                    await api.run(
                        "worker.py",
                        ["$(echo wrong)", "argument with spaces"],
                        options
                    )
                ).stdout
            );
            expect(result.prefix.startsWith(environments)).toBe(true);
            expect(result.numpy).toBe(false);
            expect(result.pydantic).toBe(true);
            expect(result.args).toEqual([
                "$(echo wrong)",
                "argument with spaces"
            ]);
            const other = new PluginPythonService(environments).forPlugin(
                "test.python",
                directory,
                { python }
            );
            expect((await other.resolve(options)).executable).toBe(
                first.executable
            );
            await expect(api.run("../outside.py")).rejects.toThrow();
            await writeFile(
                path.join(directory, "requirements.txt"),
                "-r nested.txt\n"
            );
            await expect(api.resolve(options)).rejects.toThrow(
                "self-contained"
            );
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    60_000
);

test.skipIf(!existsSync(python))(
    "failed dependency installs are removed and retryable",
    async () => {
        const directory = await mkdtemp(
            path.join(tmpdir(), "nova-python-failure-")
        );
        try {
            const environments = path.join(directory, "environments");
            await writeFile(
                path.join(directory, "requirements.txt"),
                "./missing.whl\n"
            );
            const api = new PluginPythonService(environments).forPlugin(
                "test.failure",
                directory,
                { python }
            );
            await expect(
                api.resolve({ requirements: "requirements.txt" })
            ).rejects.toThrow("setup failed");
            expect(
                await readdir(path.join(environments, "test.failure"))
            ).toEqual([]);
            await writeFile(
                path.join(directory, "requirements.txt"),
                "# Repaired\n"
            );
            expect(
                (
                    await api.resolve({ requirements: "requirements.txt" })
                ).executable.startsWith(environments)
            ).toBe(true);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    60_000
);

test.skipIf(!existsSync(python))(
    "plugin-only dependencies install from a local wheel without changing shared Python",
    async () => {
        const directory = await mkdtemp(
            path.join(tmpdir(), "nova-python-wheel-")
        );
        try {
            const wheel = zipSync(
                Object.fromEntries(
                    Object.entries({
                        "nova_test_extra/__init__.py": "VALUE = 42\n",
                        "nova_test_extra-1.0.dist-info/METADATA":
                            "Metadata-Version: 2.1\nName: nova-test-extra\nVersion: 1.0\n",
                        "nova_test_extra-1.0.dist-info/WHEEL":
                            "Wheel-Version: 1.0\nGenerator: Nova test\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
                        "nova_test_extra-1.0.dist-info/RECORD": ""
                    }).map(([name, text]) => [name, strToU8(text)])
                )
            );
            await writeFile(
                path.join(directory, "nova_test_extra-1.0-py3-none-any.whl"),
                wheel
            );
            await writeFile(
                path.join(directory, "requirements.txt"),
                "./nova_test_extra-1.0-py3-none-any.whl\n"
            );
            await writeFile(
                path.join(directory, "worker.py"),
                "import nova_test_extra\nprint(nova_test_extra.VALUE)\n"
            );
            const api = new PluginPythonService(
                path.join(directory, "environments")
            ).forPlugin("test.wheel", directory, { python });
            expect(
                (
                    await api.run("worker.py", [], {
                        requirements: "requirements.txt"
                    })
                ).stdout.trim()
            ).toBe("42");
            await expect(api.run("worker.py")).rejects.toThrow();
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    60_000
);

test.skipIf(!existsSync(python))(
    "Python progress streams live and cancellation waits for worker exit",
    async () => {
        const directory = await mkdtemp(
            path.join(tmpdir(), "nova-python-cancel-")
        );
        try {
            const marker = path.join(directory, "must-not-exist");
            await writeFile(
                path.join(directory, "slow.py"),
                "import sys,time,pathlib\nprint('ready',file=sys.stderr,flush=True)\ntime.sleep(30)\npathlib.Path(sys.argv[1]).write_text('unexpected')\n"
            );
            const api = new PluginPythonService(
                path.join(directory, "envs")
            ).forPlugin("test.cancel", directory, { python });
            const controller = new AbortController();
            let streamed = "";
            await expect(
                api.run("slow.py", [marker], {
                    signal: controller.signal,
                    onStderr(chunk) {
                        streamed += chunk;
                        if (streamed.includes("ready")) {
                            controller.abort();
                        }
                    }
                })
            ).rejects.toMatchObject({ name: "AbortError" });
            expect(streamed).toContain("ready");
            expect(existsSync(marker)).toBe(false);
            const aborted = new AbortController();
            aborted.abort();
            await expect(
                api.run("slow.py", [marker], { signal: aborted.signal })
            ).rejects.toMatchObject({ name: "AbortError" });
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    10_000
);

test("Python entry points reject absolute, escaped and non-string script arguments", async () => {
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-python-boundaries-")
    );
    try {
        const plugin = path.join(directory, "plugin");
        await mkdir(plugin);
        await writeFile(path.join(plugin, "worker.py"), "print('safe')");
        await writeFile(path.join(directory, "outside.py"), "print('outside')");
        const api = new PluginPythonService(
            path.join(directory, "envs")
        ).forPlugin("test.boundaries", plugin, {});
        for (const script of ["", path.join(plugin, "worker.py")]) {
            await expect(api.run(script)).rejects.toThrow("must be relative");
        }
        await expect(api.run("../outside.py")).rejects.toThrow("remain inside");
        await expect(api.run("worker.py", [1] as never)).rejects.toThrow(
            "arguments must be strings"
        );
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test.skipIf(process.platform === "win32" || !existsSync(python))(
    "cancelling a setup waiter aborts and removes its unfinished environment",
    async () => {
        const directory = await realpath(
            await mkdtemp(path.join(tmpdir(), "nova-setup-cancel-"))
        );
        try {
            const marker = path.join(directory, "venv-started");
            const interpreter = path.join(directory, "python-wrapper");
            const executable = await realpath(python);
            await writeFile(
                interpreter,
                `#!${executable}\nimport os,sys,time,pathlib\nif sys.argv[1:3] == ['-m','venv']:\n pathlib.Path(${JSON.stringify(marker)}).write_text('ready')\n time.sleep(30)\nos.execv(${JSON.stringify(executable)}, [${JSON.stringify(executable)}, *sys.argv[1:]])\n`
            );
            await chmod(interpreter, 0o700);
            await writeFile(
                path.join(directory, "requirements.txt"),
                "# no downloads\n"
            );
            const api = new PluginPythonService(
                path.join(directory, "environments")
            ).forPlugin("test.setup-cancel", directory, {
                python: interpreter
            });
            const controller = new AbortController();
            const pending = api.resolve({
                requirements: "requirements.txt",
                signal: controller.signal
            });
            const assertion = expect(pending).rejects.toMatchObject({
                name: "AbortError"
            });
            await vi.waitFor(() => expect(existsSync(marker)).toBe(true), {
                timeout: 10000
            });
            controller.abort();
            await assertion;
            expect(
                await readdir(
                    path.join(directory, "environments", "test.setup-cancel")
                )
            ).toEqual([]);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    15000
);
