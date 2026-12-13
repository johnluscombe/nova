/** Resolve a private packaged runtime while retaining explicit interpreter overrides. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** Interpreter-selection policy and executable locations within packaged resources. */
const AUTOMATIC_PYTHON = "auto";
const BUNDLED_PYTHON_DIRECTORY = "python";
const WINDOWS_BUNDLED_PYTHON = "python.exe";
const POSIX_PYTHON_PATH = "bin/python3";
const DEVELOPMENT_PYTHON_DIRECTORY = ".nova";
const WINDOWS_DEVELOPMENT_PYTHON = "Scripts/python.exe";

/** Runtime locations supplied by Electron, injectable for platform-independent checks. */
export interface PythonRuntimeContext {
    platform: string;
    resourcesPath?: string;
    packaged: boolean;
    home: string;
    exists: (file: string) => boolean;
}

/**
 * Select explicit Python first, then packaged Python, then the development
 * environment.
 *
 * @param configured - Configured used by resolve python runtime.
 * @param context - Host services and workspace callbacks required by this
 * operation.
 * @returns The interpreter executable and whether it is the packaged private
 * runtime.
 */
export function resolvePythonRuntime(
    configured: unknown,
    context: PythonRuntimeContext = {
        platform: process.platform,
        resourcesPath: process.resourcesPath,
        packaged: !!process.resourcesPath && !process.defaultApp,
        home: homedir(),
        exists: existsSync
    }
): { python: string; bundled: boolean } {
    if (
        configured !== undefined &&
        (typeof configured !== "string" || !configured.trim())
    ) {
        throw new Error(
            "Scientific Imagery's python parameter must be a nonempty Python executable path or command."
        );
    }
    if (typeof configured === "string" && configured !== AUTOMATIC_PYTHON) {
        return {
            python:
                configured.startsWith("~/") || configured.startsWith("~\\")
                    ? path.join(context.home, configured.slice(2))
                    : configured,
            bundled: false
        };
    }
    if (context.packaged) {
        if (!context.resourcesPath) {
            throw new Error(
                "Nova Imagery's bundled Python resources are unavailable."
            );
        }

        const python = path.join(
            context.resourcesPath,
            BUNDLED_PYTHON_DIRECTORY,
            context.platform === "win32"
                ? WINDOWS_BUNDLED_PYTHON
                : POSIX_PYTHON_PATH
        );
        if (!context.exists(python)) {
            throw new Error(
                "Nova Imagery's bundled Python runtime is missing. Reinstall Nova Imagery or configure parameters.python explicitly."
            );
        }
        return { python, bundled: true };
    }

    const development = path.join(
        context.home,
        DEVELOPMENT_PYTHON_DIRECTORY,
        context.platform === "win32"
            ? WINDOWS_DEVELOPMENT_PYTHON
            : POSIX_PYTHON_PATH
    );

    return {
        python: context.exists(development)
            ? development
            : context.platform === "win32"
              ? "python"
              : "python3",
        bundled: false
    };
}
