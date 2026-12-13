import { describe, it, expect, vi } from "vitest";
import type { PluginActionDialog, PluginActionPreview } from "@nova/plugin-sdk";
import { PluginActionDialogService } from "../../../src-electron/plugin-action-dialog";

const config: PluginActionDialog = {
    title: "Configure",
    submitLabel: "Run",
    tab: {
        id: "run",
        label: "Run",
        groups: [
            {
                id: "options",
                label: "Options",
                fields: [
                    {
                        key: "size",
                        label: "Size",
                        type: "number",
                        default: 64,
                        min: 1,
                        integer: true
                    }
                ]
            }
        ]
    }
};

describe("per-run plugin forms", () => {
    it("validates drafts, strips extra keys, and never mutates defaults", async () => {
        const send = vi.fn();
        const service = new PluginActionDialogService(send);
        const preview = vi.fn(async () => ({ summary: "Ready" }));
        const result = service.configure(
            config,
            preview,
            new AbortController().signal
        );
        expect(send).toHaveBeenCalledWith(config);
        await expect(service.preview({ size: 0 }, false)).rejects.toThrow(
            "Invalid value"
        );
        expect(() => service.answer({ size: 1.5 })).toThrow("Invalid value");
        await expect(
            service.preview({ size: 128, extra: true }, false)
        ).resolves.toEqual({ summary: "Ready" });
        expect(preview).toHaveBeenCalledWith({ size: 128 }, false);
        service.answer({ size: 256, extra: true });
        await expect(result).resolves.toEqual({ size: 256 });
        expect(config.tab.groups[0]!.fields[0]!.default).toBe(64);
        await expect(service.preview({ size: 64 }, false)).rejects.toThrow(
            "unavailable"
        );
    });

    it("closes on abort and rejects overlapping previews and unsafe content", async () => {
        const controller = new AbortController();
        const service = new PluginActionDialogService(() => {});
        let finish!: (value: { summary: string; imageDataUrl: string }) => void;
        const result = service.configure(
            config,
            () =>
                new Promise(resolve => {
                    finish = resolve;
                }),
            controller.signal
        );
        const preview = service.preview({ size: 64 }, true);
        await expect(service.preview({ size: 64 }, true)).rejects.toThrow(
            "unavailable"
        );
        expect(() => service.answer({ size: 64 })).toThrow("Wait");
        controller.abort();
        await expect(result).resolves.toBeNull();
        finish({
            summary: "Ready",
            imageDataUrl: "https://untrusted/image.png"
        });
        await expect(preview).rejects.toThrow("Invalid plugin preview");
    });
});

it("preserves incomplete plans and rejects malformed preview geometry", async () => {
    const service = new PluginActionDialogService(() => {});
    let draft: PluginActionPreview = {
        summary: "Select a reference target",
        ready: false,
        sourceDimensions: { width: 512, height: 256 }
    };
    const result = service.configure(
        config,
        async () => draft,
        new AbortController().signal
    );
    await expect(service.preview({ size: 64 }, false)).resolves.toEqual(draft);
    for (const invalid of [
        { ready: "false" },
        { sourceDimensions: { width: 0, height: 256 } },
        { sourceDimensions: { width: 512, height: 1.5 } }
    ]) {
        draft = { summary: "Invalid", ...invalid } as PluginActionPreview;
        await expect(service.preview({ size: 64 }, false)).rejects.toThrow(
            "Invalid plugin preview"
        );
    }
    service.answer(null);
    await expect(result).resolves.toBeNull();
});

it("allows only bounded invocation-owned commands and validates draft values", async () => {
    const handler = vi.fn(async (_name, values, payload) => ({
        values,
        payload
    }));
    const service = new PluginActionDialogService(() => {});
    const result = service.configure(
        { ...config, commands: ["presets:save"] },
        async () => ({ summary: "Ready" }),
        new AbortController().signal,
        handler
    );
    await expect(
        service.command("unknown", { size: 64 }, null)
    ).rejects.toThrow("unavailable");
    await expect(
        service.command("presets:save", { size: 0 }, null)
    ).rejects.toThrow("Invalid value");
    await expect(
        service.command("presets:save", { size: 64 }, "x".repeat(65537))
    ).rejects.toThrow("64 KiB");
    await expect(
        service.command("presets:save", { size: 64 }, { value: NaN })
    ).rejects.toThrow("Invalid plugin command data");
    expect(handler).not.toHaveBeenCalled();
    await expect(
        service.command(
            "presets:save",
            { size: 128, extra: true },
            { name: "Example" }
        )
    ).resolves.toEqual({ values: { size: 128 }, payload: { name: "Example" } });
    service.answer(null);
    await expect(result).resolves.toBeNull();
});

it("does not deliver stale commands after cancellation or overlap requests", async () => {
    const service = new PluginActionDialogService(() => {});
    let finish!: (value: null) => void;
    const result = service.configure(
        { ...config, commands: ["browse"] },
        async () => ({ summary: "Ready" }),
        new AbortController().signal,
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const command = service.command("browse", { size: 64 }, null);
    await expect(service.preview({ size: 64 }, false)).rejects.toThrow(
        "unavailable"
    );
    expect(() => service.answer({ size: 64 })).toThrow("Wait");
    service.answer(null);
    finish(null);
    await expect(command).rejects.toThrow("closed");
    await expect(result).resolves.toBeNull();
});

it("rejects overlapping forms and malformed titles, commands and transport values", async () => {
    const service = new PluginActionDialogService(() => {});
    const preview = async () => ({ summary: "Ready" });
    const signal = new AbortController().signal;
    for (const dialog of [
        { ...config, title: "" },
        { ...config, submitLabel: "x".repeat(121) },
        { ...config, commands: ["duplicate", "duplicate"] },
        { ...config, commands: ["Invalid command"] }
    ]) {
        expect(() => service.configure(dialog, preview, signal)).toThrow(
            "Invalid plugin dialog"
        );
    }
    const result = service.configure(
        { ...config, commands: ["inspect"] },
        preview,
        signal,
        async () => null
    );
    expect(() => service.configure(config, preview, signal)).toThrow(
        "already open"
    );
    expect(() => service.answer(null)).not.toThrow();
    await expect(result).resolves.toBeNull();
    service.answer(null);

    const next = service.configure(
        { ...config, commands: ["inspect"] },
        preview,
        signal,
        async () => null
    );
    await expect(
        service.preview(null as unknown as Record<string, number>, false)
    ).rejects.toThrow("No active plugin configuration");
    await expect(
        service.command("inspect", { size: 64 }, undefined as unknown as null)
    ).rejects.toThrow("Invalid plugin command data");
    service.answer(null);
    await expect(next).resolves.toBeNull();
});
