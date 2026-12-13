import type {
    PluginActionValues,
    PluginActionPreview,
    JsonValue
} from "@nova/plugin-sdk";
import {
    validatePluginSettings,
    validateSettingValue,
    settingsFields
} from "../src/types/plugin-settings";
import type { HostedActionDialog } from "../src/types/plugin-ui";

/** Bound the command surface exposed to a sandboxed plugin dialog. */
const MAX_DIALOG_COMMANDS = 32;

/** Own one invocation's form, validating renderer input before plugin callbacks. */
export class PluginActionDialogService {
    private pending:
        | {
              dialog: HostedActionDialog;
              resolve: (values: PluginActionValues | null) => void;
              preview: (
                  values: PluginActionValues,
                  render: boolean
              ) => Promise<PluginActionPreview>;
              command?: (
                  name: string,
                  values: PluginActionValues,
                  payload: JsonValue
              ) => Promise<JsonValue>;
              busy: boolean;
          }
        | undefined;

    private readonly send: (dialog: HostedActionDialog) => void;

    constructor(send: (dialog: HostedActionDialog) => void) {
        this.send = send;
    }

    /**
     * Present a validated schema until submission, cancellation, or abort.
     *
     * @param dialog - Dialog used by configure.
     * @param preview - Preview data or whether a bounded preview is requested.
     * @param signal - Optional cancellation signal for pending asynchronous
     * work.
     * @param command - Command used by configure.
     * @returns Present a validated schema until submission, cancellation, or
     * abort.
     */
    configure(
        dialog: HostedActionDialog,
        preview: (
            values: PluginActionValues,
            render: boolean
        ) => Promise<PluginActionPreview>,
        signal: AbortSignal,
        command?: (
            name: string,
            values: PluginActionValues,
            payload: JsonValue
        ) => Promise<JsonValue>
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
        if (
            dialog.commands !== undefined &&
            (!Array.isArray(dialog.commands) ||
                dialog.commands.length > MAX_DIALOG_COMMANDS ||
                new Set(dialog.commands).size !== dialog.commands.length ||
                dialog.commands.some(
                    name =>
                        typeof name !== "string" ||
                        !/^[a-z][a-z0-9:-]{0,79}$/.test(name)
                ))
        ) {
            throw new Error("Invalid plugin dialog commands.");
        }
        signal.throwIfAborted();
        return new Promise(resolve => {
            const abort = () => this.answer(null);

            this.pending = {
                dialog,
                preview,
                ...(command && { command }),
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

    /**
     * Whitelist and validate every declared field without accepting extra
     * keys.
     *
     * @param input - Original value or source data to inspect.
     * @returns Whitelist and validate every declared field without accepting
     * extra keys.
     */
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

    /**
     * Resolve only the active form; cancellation is allowed during preview
     * work.
     *
     * @param input - Original value or source data to inspect.
     */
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

    /**
     * Invoke only commands declared by the owning plugin for this active form.
     *
     * @param name - Display name or stable key used to identify the target.
     * @param input - Original value or source data to inspect.
     * @param payload - External message payload to validate before use.
     * @returns Invoke only commands declared by the owning plugin for this
     * active form.
     */
    async command(
        name: string,
        input: PluginActionValues,
        payload: JsonValue
    ): Promise<JsonValue> {
        const pending = this.pending;
        if (
            !pending ||
            pending.busy ||
            !pending.command ||
            !pending.dialog.commands?.includes(name)
        ) {
            throw new Error("Plugin command is unavailable.");
        }
        const values = this.values(input);
        const safePayload = boundedJSON(payload);
        pending.busy = true;
        try {
            const result = boundedJSON(
                await pending.command(name, values, safePayload)
            );
            if (this.pending !== pending) {
                throw new Error("Plugin dialog closed.");
            }
            return result;
        } finally {
            pending.busy = false;
        }
    }

    /**
     * Run one preview at a time and bound content returned to the renderer.
     *
     * @param input - Original value or source data to inspect.
     * @param render - Whether to calculate image preview pixels as well as
     * metadata.
     * @returns Execution result for one preview at a time and bound content
     * returned to the renderer.
     */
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
                (result.ready !== undefined &&
                    typeof result.ready !== "boolean") ||
                (result.sourceDimensions !== undefined &&
                    ![
                        result.sourceDimensions.width,
                        result.sourceDimensions.height
                    ].every(
                        value => Number.isSafeInteger(value) && value > 0
                    )) ||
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

/**
 * Bound transport data and reject non-JSON values before plugin callbacks.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Bound transport data and reject non-JSON values before plugin
 * callbacks.
 */
function boundedJSON(value: JsonValue): JsonValue {
    const encoded = JSON.stringify(value, (_key, item) => {
        if (typeof item === "number" && !Number.isFinite(item)) {
            throw new Error("Invalid plugin command data.");
        }
        if (
            item === undefined ||
            typeof item === "function" ||
            typeof item === "bigint"
        ) {
            throw new Error("Invalid plugin command data.");
        }
        return item;
    });
    if (!encoded || Buffer.byteLength(encoded, "utf8") > 65536) {
        throw new Error("Plugin command data exceeds 64 KiB.");
    }
    return JSON.parse(encoded) as JsonValue;
}
