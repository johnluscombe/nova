/** Resolve a private packaged runtime while retaining explicit interpreter overrides. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** Runtime locations supplied by Electron, injectable for platform-independent checks. */
export interface PythonRuntimeContext {
    platform: string;
    resourcesPath?: string;
    packaged: boolean;
    home: string;
    exists: (file: string) => boolean;
}

/** Select explicit Python first, then packaged Python, then the development environment. */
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
    if (typeof configured === "string" && configured !== "auto") {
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
            throw new Error("Nova's bundled Python resources are unavailable.");
        }
        const python = path.join(
            context.resourcesPath,
            "python",
            context.platform === "win32" ? "python.exe" : "bin/python3"
        );
        if (!context.exists(python)) {
            throw new Error(
                "Nova's bundled Python runtime is missing. Reinstall Nova or configure parameters.python explicitly."
            );
        }
        return { python, bundled: true };
    }
    const development = path.join(
        context.home,
        ".nova",
        context.platform === "win32" ? "Scripts/python.exe" : "bin/python3"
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
