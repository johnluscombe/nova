import { describe, it, expect, vi } from "vitest";
import { PluginActionDialogService } from "../../../src-electron/plugin-action-dialog";
import type { PluginActionDialog } from "@nova/plugin-sdk";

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
