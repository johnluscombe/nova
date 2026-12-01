import type {
    PluginPythonRuntime,
    PluginPythonOptions,
    PluginPythonAPI,
    PluginParameters
} from "@nova/plugin-sdk";
/** Main-process Python services shared by installed and bundled plugins. */
import { execFile, type ExecFileOptions } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { resolvePythonRuntime } from "./electron-assets/scientific/backend/python-runtime";

const executeFile = promisify(execFile);

/** Run asynchronously and wait for process exit before allowing output cleanup. */
async function execute(
    file: string,
    args: string[],
    options: ExecFileOptions & {
        onStderr?: (chunk: string) => void;
    }
) {
    const { onStderr, ...native } = options;
    const operation = executeFile(file, args, { ...native, encoding: "utf8" });
    const closed = new Promise<void>(resolve =>
        operation.child.once("close", () => resolve())
    );
    if (onStderr) {
        operation.child.stderr?.setEncoding("utf8");
        operation.child.stderr?.on("data", onStderr);
    }
    try {
        return await operation;
    } finally {
        await closed;
    }
}

/** Await shared setup without allowing one cancelled waiter to stop others. */
async function waitForSetup<T>(
    promise: Promise<T>,
    signal?: AbortSignal
): Promise<T> {
    signal?.throwIfAborted();
    if (!signal) {
        return promise;
    }
    let cancel: () => void = () => {};
    try {
        return await Promise.race([
            promise,
            new Promise<never>((_resolve, reject) => {
                cancel = () => reject(signal.reason);
                signal.addEventListener("abort", cancel, { once: true });
            })
        ]);
    } finally {
        signal.removeEventListener("abort", cancel);
    }
}

/** Reject references outside the plugin while allowing ordinary nested script paths. */
async function pluginFile(directory: string, file: string): Promise<string> {
    if (typeof file !== "string" || !file || path.isAbsolute(file)) {
        throw new Error(
            "Python script and requirements paths must be relative to the plugin."
        );
    }
    const root = await realpath(directory);
    const result = await realpath(path.join(root, file));
    const relative = path.relative(root, result);
    if (
        relative === ".." ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error("Python file must remain inside its plugin directory.");
    }
    return result;
}

/** Serialize environment preparation and cache completed, plugin-scoped environments. */
export class PluginPythonService {
    private readonly pending = new Map<
        string,
        {
            promise: Promise<PluginPythonRuntime>;
            controller: AbortController;
            users: number;
            settled: boolean;
        }
    >();

    private readonly environmentsDirectory: string;

    constructor(environmentsDirectory: string) {
        this.environmentsDirectory = environmentsDirectory;
    }

    /** Create lazy services; discovery never installs packages or starts Python. */
    forPlugin(
        pluginId: string,
        directory: string,
        parameters: PluginParameters
    ): PluginPythonAPI {
        const resolve = async (
            options: PluginPythonOptions = {}
        ): Promise<PluginPythonRuntime> => {
            options.signal?.throwIfAborted();
            const base = resolvePythonRuntime(parameters.python);
            const env: NodeJS.ProcessEnv = {
                ...process.env,
                PYTHONNOUSERSITE: "1",
                PYTHONDONTWRITEBYTECODE: "1",
                PYTHONIOENCODING: "utf-8",
                MPLCONFIGDIR: path.join(tmpdir(), "nova-matplotlib")
            };
            delete env.PYTHONHOME;
            delete env.PYTHONPATH;
            delete env.VIRTUAL_ENV;
            const shared = { executable: base.python, env };
            if (!options.requirements) {
                return shared;
            }
            const requirements = await pluginFile(
                directory,
                options.requirements
            );
            const contents = await readFile(requirements, "utf8");
            // Nested requirement files have independent contents; reject them rather than cache stale inputs.
            if (
                /^\s*(?:-r|--requirement|-c|--constraint)(?:\s|=|[^-\s])/m.test(
                    contents
                )
            ) {
                throw new Error(
                    "Plugin environments require a self-contained requirements file; nested requirements/constraints are not supported."
                );
            }
            const identity = await execute(
                base.python,
                ["-c", "import sys; print(sys.executable); print(sys.version)"],
                {
                    env,
                    timeout: 30_000,
                    maxBuffer: 16384,
                    ...(options.signal ? { signal: options.signal } : {})
                }
            );
            const fingerprint = createHash("sha256")
                .update(
                    JSON.stringify([
                        pluginId,
                        directory,
                        base.python,
                        identity.stdout,
                        contents,
                        options.environmentVersion ?? ""
                    ])
                )
                .digest("hex");
            const key = path.join(
                this.environmentsDirectory,
                pluginId,
                fingerprint
            );
            let preparation = this.pending.get(key);
            if (preparation?.controller.signal.aborted) {
                await waitForSetup(
                    preparation.promise.catch(() => undefined),
                    options.signal
                );
                preparation = this.pending.get(key);
            }
            if (!preparation) {
                const controller = new AbortController();
                preparation = {
                    promise: this.prepare(
                        key,
                        requirements,
                        shared,
                        controller.signal
                    ),
                    controller,
                    users: 0,
                    settled: false
                };
                this.pending.set(key, preparation);
                const current = preparation;
                void current.promise.then(
                    () => {
                        current.settled = true;
                    },
                    () => {
                        current.settled = true;
                        if (this.pending.get(key) === current) {
                            this.pending.delete(key);
                        }
                    }
                );
            }
            preparation.users++;
            try {
                return await waitForSetup(preparation.promise, options.signal);
            } finally {
                preparation.users--;
                if (!preparation.users && !preparation.settled) {
                    preparation.controller.abort();
                    await preparation.promise.catch(() => undefined);
                }
            }
        };
        return {
            resolve,
            run: async (script, args = [], options = {}) => {
                const file = await pluginFile(directory, script);
                if (
                    !Array.isArray(args) ||
                    args.some(arg => typeof arg !== "string")
                ) {
                    throw new Error("Python arguments must be strings.");
                }
                const runtime = await resolve(options);
                options.signal?.throwIfAborted();
                return execute(runtime.executable, [file, ...args], {
                    env: runtime.env,
                    cwd: directory,
                    windowsHide: true,
                    timeout: options.timeout ?? 120_000,
                    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
                    ...(options.signal ? { signal: options.signal } : {}),
                    ...(options.onStderr ? { onStderr: options.onStderr } : {})
                });
            }
        };
    }

    /** Install dependencies outside the application; publish completion only after pip succeeds. */
    private async prepare(
        directory: string,
        requirements: string,
        base: PluginPythonRuntime,
        signal: AbortSignal
    ): Promise<PluginPythonRuntime> {
        const executable = path.join(
            directory,
            process.platform === "win32" ? "Scripts/python.exe" : "bin/python"
        );
        const runtime = {
            executable,
            env: {
                ...base.env,
                VIRTUAL_ENV: directory,
                PATH: `${path.dirname(executable)}${path.delimiter}${base.env.PATH ?? ""}`
            }
        };
        try {
            if (
                JSON.parse(
                    await readFile(
                        path.join(directory, "nova-environment.json"),
                        "utf8"
                    )
                ).complete === true
            ) {
                await realpath(executable);
                return runtime;
            }
        } catch {
            // Interrupted installations are rebuilt in this generated cache directory.
        }
        await rm(directory, { recursive: true, force: true });
        await mkdir(directory, { recursive: true });
        try {
            await execute(
                base.executable,
                ["-m", "venv", "--copies", directory],
                {
                    env: base.env,
                    timeout: 120_000,
                    maxBuffer: 1024 * 1024,
                    windowsHide: true,
                    signal
                }
            );
            await execute(
                executable,
                [
                    "-m",
                    "pip",
                    "--isolated",
                    "install",
                    "--disable-pip-version-check",
                    "--no-input",
                    "--only-binary=:all:",
                    "-r",
                    requirements
                ],
                {
                    env: runtime.env,
                    cwd: path.dirname(requirements),
                    timeout: 600_000,
                    maxBuffer: 16 * 1024 * 1024,
                    windowsHide: true,
                    signal
                }
            );
            await writeFile(
                path.join(directory, "nova-environment.json"),
                JSON.stringify({ complete: true })
            );
            return runtime;
        } catch (cause) {
            await rm(directory, { recursive: true, force: true });
            throw new Error(
                `Plugin Python environment setup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
                { cause }
            );
        }
    }
}
