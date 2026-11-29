import type { PluginFileDialogOptions } from "@nova/plugin-sdk";

/**
 * Validate plugin-supplied file dialog preferences before invoking Electron.
 *
 * @param value - Dialog preferences supplied by a loaded plugin.
 * @returns Validated title, initial path, and file filters.
 */
export function pluginDialogOptions(value: PluginFileDialogOptions) {
    if (
        !value ||
        typeof value.title !== "string" ||
        !value.title.trim() ||
        value.title.length > 200 ||
        (value.defaultPath !== undefined &&
            typeof value.defaultPath !== "string") ||
        !Array.isArray(value.extensions) ||
        !value.extensions.length ||
        value.extensions.length > 30 ||
        value.extensions.some(
            extension =>
                typeof extension !== "string" || !/^[a-z0-9]+$/.test(extension)
        )
    ) {
        throw new Error("Invalid plugin file dialog options.");
    }

    return {
        title: value.title,
        ...(value.defaultPath === undefined
            ? {}
            : { defaultPath: value.defaultPath }),
        filters: [{ name: value.title, extensions: [...value.extensions] }]
    };
}
