import { mkdtemp, writeFile, mkdir, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it, expect } from "vitest";
import { readPluginUI, PluginUIStore } from "../../../src-electron/plugin-ui";

it("loads only bounded HTML inside the invoking plugin, including symlink checks", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "nova-ui-test-"));
    try {
        const plugin = path.join(root, "plugin");
        await mkdir(path.join(plugin, "ui"), { recursive: true });
        await writeFile(
            path.join(plugin, "ui/main.html"),
            "<div>Plugin UI</div>"
        );
        await expect(readPluginUI(plugin, "ui/main.html")).resolves.toBe(
            "<div>Plugin UI</div>"
        );
        for (const entry of [
            "../outside.html",
            "/etc/passwd",
            "http://host/ui.html",
            "ui/main.js",
            "ui\\main.html"
        ]) {
            await expect(readPluginUI(plugin, entry)).rejects.toThrow(
                "Invalid plugin UI"
            );
        }
        await writeFile(path.join(root, "outside.html"), "outside");
        if (process.platform !== "win32") {
            await symlink(
                path.join(root, "outside.html"),
                path.join(plugin, "ui/link.html")
            );
            await expect(readPluginUI(plugin, "ui/link.html")).rejects.toThrow(
                "inside its plugin directory"
            );
        }
        await writeFile(
            path.join(plugin, "ui/large.html"),
            "x".repeat(4 * 1024 * 1024 + 1)
        );
        await expect(readPluginUI(plugin, "ui/large.html")).rejects.toThrow(
            "4 MiB"
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

it("serves only live invocation URLs with an independent restrictive policy", async () => {
    const store = new PluginUIStore();
    const url = store.create("<div>Content</div>");
    const response = store.respond(new Request(url));
    expect(await response.text()).toContain("<div>Content</div>");
    expect(response.headers.get("Content-Security-Policy")).toContain(
        "connect-src 'none'"
    );
    expect(response.headers.get("Content-Security-Policy")).not.toContain(
        "unsafe-eval"
    );
    expect(store.respond(new Request(url, { method: "POST" })).status).toBe(
        404
    );
    store.release(url);
    expect(store.respond(new Request(url)).status).toBe(404);
});
