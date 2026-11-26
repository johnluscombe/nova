/** Main-process Python services shared by installed and bundled plugins. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { resolvePythonRuntime } from "./electron-assets/scientific/backend/python-runtime";
import type { PluginParameters } from "../src/types/image";

const execute = promisify(execFile);

/** A resolved interpreter and a clean environment suitable for shell-free execution. */
export interface PluginPythonRuntime {
    /** Absolute interpreter path, or the explicit/development Python command. */
    executable: string;

    /** Child-process environment isolated from user Python packages and path injection. */
    env: NodeJS.ProcessEnv;
}

/** Optional dependencies installed into a plugin-private environment on first use. */
export interface PluginPythonOptions {
    /** Relative requirements file inside the plugin directory; omit to share base Python. */
    requirements?: string;

    /** Change this value to refresh an otherwise cached dependency environment. */
    environmentVersion?: string;
}

/** Shared Python API injected through a plugin's optional initialize hook. */
export interface PluginPythonAPI {
    /** Resolve shared Python or lazily prepare a plugin-private dependency environment. */
    resolve(options?: PluginPythonOptions): Promise<PluginPythonRuntime>;

    /** Execute a plugin-local script without a shell, preparing dependencies if requested. */
    run(
        script: string,
        args?: string[],
        options?: PluginPythonOptions & {
            /** Execution deadline in milliseconds; defaults to two minutes. */
            timeout?: number;

            /** Maximum captured stdout/stderr bytes; defaults to 16 MiB. */
            maxBuffer?: number;
        }
    ): Promise<{ stdout: string; stderr: string }>;
}

/** Services supplied once when the main-process plugin module is loaded. */
export interface ImagePluginContext {
    /** Stable manifest ID used to scope private dependency environments. */
    pluginId: string;

    /** Absolute installed plugin directory. */
    directory: string;

    /** Shared interpreter resolution and isolated dependency execution. */
    python: PluginPythonAPI;

    /** Importable shared scientific factory module, resolved by the application. */
    scientific?: { module: string };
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
    private readonly pending = new Map<string, Promise<PluginPythonRuntime>>();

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
                { env, timeout: 30_000, maxBuffer: 16384 }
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
            if (!preparation) {
                preparation = this.prepare(key, requirements, shared);
                this.pending.set(key, preparation);
                void preparation.catch(() => this.pending.delete(key));
            }
            return preparation;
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
                return execute(runtime.executable, [file, ...args], {
                    env: runtime.env,
                    cwd: directory,
                    windowsHide: true,
                    timeout: options.timeout ?? 120_000,
                    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024
                });
            }
        };
    }

    /** Install dependencies outside the application; publish completion only after pip succeeds. */
    private async prepare(
        directory: string,
        requirements: string,
        base: PluginPythonRuntime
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
                    windowsHide: true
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
                    windowsHide: true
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
