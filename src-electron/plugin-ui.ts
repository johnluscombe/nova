import { randomUUID } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Resolve only a bounded HTML fragment inside the installed invoking plugin.
 *
 * @param directory - Local directory containing the relevant source or
 * generated files.
 * @param entry - Entry used by read plugin ui.
 * @returns Resolved only a bounded HTML fragment inside the installed invoking
 * plugin.
 */
export async function readPluginUI(
    directory: string,
    entry: string
): Promise<string> {
    if (
        typeof entry !== "string" ||
        entry.length > 240 ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_./-]*\.html$/.test(entry) ||
        entry.split("/").includes("..")
    ) {
        throw new Error("Invalid plugin UI entry.");
    }
    const root = await realpath(directory);
    const file = await realpath(path.resolve(root, entry));
    const relative = path.relative(root, file);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error("Plugin UI must remain inside its plugin directory.");
    }
    const info = await stat(file);
    if (!info.isFile() || info.size > 4 * 1024 * 1024) {
        throw new Error("Plugin UI must be an HTML file no larger than 4 MiB.");
    }
    return readFile(file, "utf8");
}

/** Own ephemeral browser documents for active plugin invocations only. */
export class PluginUIStore {
    private readonly documents = new Map<string, string>();

    /**
     * Allocate an unguessable local UI URL without exposing installation
     * paths.
     *
     * @param html - Html used by create.
     * @returns Allocate an unguessable local UI URL without exposing
     * installation paths.
     */
    create(html: string): string {
        const url = `nova-plugin-ui://dialog/${randomUUID()}`;
        this.documents.set(url, html);
        return url;
    }

    /**
     * Revoke the document when its action completes, fails, or is cancelled.
     *
     * @param url - Url used by release.
     */
    release(url: string): void {
        this.documents.delete(url);
    }

    /**
     * Serve only the exact active URL with an independent, restrictive CSP.
     *
     * @param request - External operation request, including its source and
     * options.
     * @returns Serve only the exact active URL with an independent,
     * restrictive CSP.
     */
    respond(request: Request): Response {
        const html = this.documents.get(request.url);
        if (request.method !== "GET" || html === undefined) {
            return new Response("Not found", { status: 404 });
        }
        return new Response(
            `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;font-family:Arial,sans-serif;font-size:14px}</style></head><body>${html}</body></html>`,
            {
                headers: {
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "no-store",
                    "Referrer-Policy": "no-referrer",
                    "X-Content-Type-Options": "nosniff",
                    "Content-Security-Policy":
                        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"
                }
            }
        );
    }
}

/** Shared protocol store; all entries are revoked by their owning invocation. */
export const pluginUIs = new PluginUIStore();
