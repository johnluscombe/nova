import type {
    PluginActionDialog,
    PluginActionValues,
    PluginActionPreview
} from "@nova/plugin-sdk";
import {
    validatePluginSettings,
    validateSettingValue,
    settingsFields
} from "../src/types/plugin-settings";

/** Own one invocation's form, validating renderer input before plugin callbacks. */
export class PluginActionDialogService {
    private pending:
        | {
              dialog: PluginActionDialog;
              resolve: (values: PluginActionValues | null) => void;
              preview: (
                  values: PluginActionValues,
                  render: boolean
              ) => Promise<PluginActionPreview>;
              busy: boolean;
          }
        | undefined;

    private readonly send: (dialog: PluginActionDialog) => void;

    constructor(send: (dialog: PluginActionDialog) => void) {
        this.send = send;
    }

    /** Present a validated schema until submission, cancellation, or abort. */
    configure(
        dialog: PluginActionDialog,
        preview: (
            values: PluginActionValues,
            render: boolean
        ) => Promise<PluginActionPreview>,
        signal: AbortSignal
    ): Promise<PluginActionValues | null> {
        if (this.pending) {
            throw new Error("A plugin dialog is already open.");
        }
        validatePluginSettings({ tabs: [dialog.tab] });
        if (
            !dialog.title ||
            dialog.title.length > 120 ||
            !dialog.submitLabel ||
            dialog.submitLabel.length > 120
        ) {
            throw new Error("Invalid plugin dialog title.");
        }
        signal.throwIfAborted();
        return new Promise(resolve => {
            const abort = () => this.answer(null);
            this.pending = {
                dialog,
                preview,
                busy: false,
                resolve: values => {
                    signal.removeEventListener("abort", abort);
                    resolve(values);
                }
            };
            signal.addEventListener("abort", abort, { once: true });
            this.send(dialog);
        });
    }

    /** Whitelist and validate every declared field without accepting extra keys. */
    private values(input: PluginActionValues): PluginActionValues {
        if (!this.pending || !input || typeof input !== "object") {
            throw new Error("No active plugin configuration.");
        }
        return Object.fromEntries(
            settingsFields({ tabs: [this.pending.dialog.tab] }).map(field => [
                field.key,
                validateSettingValue(field, input[field.key])
            ])
        );
    }

    /** Resolve only the active form; cancellation is allowed during preview work. */
    answer(input: PluginActionValues | null): void {
        const pending = this.pending;
        if (!pending) {
            return;
        }
        if (input !== null && pending.busy) {
            throw new Error("Wait for the preview to finish.");
        }
        const values = input === null ? null : this.values(input);
        this.pending = undefined;
        pending.resolve(values);
    }

    /** Run one preview at a time and bound content returned to the renderer. */
    async preview(
        input: PluginActionValues,
        render: boolean
    ): Promise<PluginActionPreview> {
        const pending = this.pending;
        if (!pending || pending.busy) {
            throw new Error("Preview is unavailable.");
        }
        const values = this.values(input);
        pending.busy = true;
        try {
            const result = await pending.preview(values, render === true);
            if (
                typeof result?.summary !== "string" ||
                result.summary.length > 20000 ||
                (result.imageDataUrl !== undefined &&
                    (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(
                        result.imageDataUrl
                    ) ||
                        result.imageDataUrl.length > 4 * 1024 * 1024))
            ) {
                throw new Error("Invalid plugin preview.");
            }
            return result;
        } finally {
            pending.busy = false;
        }
    }
}
