import type {
    PluginSettings,
    PluginSettingField,
    PluginSettingValue,
    PluginParameters
} from "@nova/plugin-sdk";

const reserved = new Set([
    "python",
    "managedDependencies",
    "rasterBand",
    "__proto__",
    "constructor",
    "prototype"
]);
const kinds = new Set([
    "text",
    "number",
    "boolean",
    "select",
    "file",
    "directory"
]);

/**
 * Require bounded, readable manifest text.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Require bounded, readable manifest text.
 */
function label(value: unknown): value is string {
    return typeof value === "string" && !!value.trim() && value.length <= 120;
}

/**
 * Flatten declared fields in display order.
 *
 * @param settings - Validated application or plugin settings.
 * @returns Flatten declared fields in display order.
 */
export function settingsFields(
    settings?: PluginSettings
): PluginSettingField[] {
    return (
        settings?.tabs.flatMap(tab =>
            tab.groups.flatMap(group => group.fields)
        ) ?? []
    );
}

/**
 * Validate one preference without coercing untrusted renderer values.
 *
 * @param field - Schema field describing the value being validated.
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated one preference without coercing untrusted renderer
 * values.
 */
export function validateSettingValue(
    field: PluginSettingField,
    value: unknown
): PluginSettingValue {
    let valid = false;
    switch (field.type) {
        case "number":
            valid =
                typeof value === "number" &&
                Number.isFinite(value) &&
                (!field.integer || Number.isSafeInteger(value)) &&
                (field.min === undefined || value >= field.min) &&
                (field.max === undefined || value <= field.max);
            break;
        case "boolean":
            valid = typeof value === "boolean";
            break;
        case "select":
            valid =
                field.options?.some(option => option.value === value) ?? false;
            break;
        default:
            valid =
                typeof value === "string" &&
                value.length <= 4096 &&
                !value.includes("\0") &&
                (!field.required || !!value.trim());
    }
    if (!valid) {
        throw new Error(`Invalid value for ${field.label}.`);
    }
    return value as PluginSettingValue;
}

/**
 * Validate plugin-owned schema before it reaches form rendering or storage.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated plugin-owned schema before it reaches form rendering or
 * storage.
 */
export function validatePluginSettings(value: unknown): PluginSettings {
    const schema = value as PluginSettings;
    if (
        !schema ||
        !Array.isArray(schema.tabs) ||
        !schema.tabs.length ||
        schema.tabs.length > 10
    ) {
        throw new Error("Invalid plugin settings tabs.");
    }
    const keys = new Set<string>();
    const tabs = new Set<string>();
    for (const tab of schema.tabs) {
        if (
            !tab ||
            !label(tab.id) ||
            !label(tab.label) ||
            tabs.has(tab.id) ||
            !Array.isArray(tab.groups) ||
            !tab.groups.length ||
            tab.groups.length > 20
        ) {
            throw new Error("Invalid or duplicate settings tab.");
        }
        tabs.add(tab.id);
        const groups = new Set<string>();
        for (const group of tab.groups) {
            if (
                !group ||
                !label(group.id) ||
                !label(group.label) ||
                groups.has(group.id) ||
                (group.description !== undefined &&
                    (typeof group.description !== "string" ||
                        group.description.length > 2000)) ||
                !Array.isArray(group.fields) ||
                !group.fields.length ||
                group.fields.length > 50
            ) {
                throw new Error("Invalid or duplicate settings group.");
            }
            groups.add(group.id);
            for (const field of group.fields) {
                if (
                    !field ||
                    typeof field.key !== "string" ||
                    !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(field.key) ||
                    reserved.has(field.key) ||
                    keys.has(field.key) ||
                    !label(field.label) ||
                    !kinds.has(field.type) ||
                    (field.description !== undefined &&
                        (typeof field.description !== "string" ||
                            field.description.length > 2000)) ||
                    (field.required !== undefined &&
                        typeof field.required !== "boolean") ||
                    (field.integer !== undefined &&
                        typeof field.integer !== "boolean") ||
                    [field.min, field.max, field.step].some(
                        number =>
                            number !== undefined &&
                            (typeof number !== "number" ||
                                !Number.isFinite(number))
                    ) ||
                    (field.min !== undefined &&
                        field.max !== undefined &&
                        field.min > field.max) ||
                    (field.step !== undefined && field.step <= 0)
                ) {
                    throw new Error(
                        "Invalid, reserved, or duplicate settings field."
                    );
                }
                keys.add(field.key);
                if (field.type === "select") {
                    if (
                        !Array.isArray(field.options) ||
                        !field.options.length ||
                        field.options.length > 100 ||
                        field.options.some(
                            option =>
                                !option ||
                                !label(option.label) ||
                                !["string", "number", "boolean"].includes(
                                    typeof option.value
                                ) ||
                                typeof option.value !== typeof field.default ||
                                (typeof option.value === "number" &&
                                    !Number.isFinite(option.value))
                        ) ||
                        new Set(field.options.map(option => option.value))
                            .size !== field.options.length
                    ) {
                        throw new Error("Invalid settings choices.");
                    }
                } else if (field.options !== undefined) {
                    throw new Error("Only select fields accept choices.");
                }
                validateSettingValue(field, field.default);
            }
        }
    }
    return schema;
}

/**
 * Resolve a full draft; reject missing and undeclared fields instead of
 * dropping them.
 *
 * @param settings - Validated application or plugin settings.
 * @param values - Selected values in their original numerical or setting
 * representation.
 * @returns Resolved a full draft; reject missing and undeclared fields instead
 * of dropping them.
 */
export function validateSettingsValues(
    settings: PluginSettings,
    values: unknown
): Record<string, PluginSettingValue> {
    const fields = settingsFields(settings);
    if (
        !values ||
        typeof values !== "object" ||
        Array.isArray(values) ||
        Object.keys(values).length !== fields.length ||
        Object.keys(values).some(
            key => !fields.some(field => field.key === key)
        )
    ) {
        throw new Error("Settings must contain exactly the declared fields.");
    }
    return Object.fromEntries(
        fields.map(field => [
            field.key,
            validateSettingValue(field, (values as PluginParameters)[field.key])
        ])
    );
}

/**
 * Create a fresh draft for Restore defaults without editing plugin.json.
 *
 * @param settings - Validated application or plugin settings.
 * @returns A fresh draft for Restore defaults without editing plugin.json.
 */
export function settingsDefaults(
    settings?: PluginSettings
): Record<string, PluginSettingValue> {
    return Object.fromEntries(
        settingsFields(settings).map(field => [field.key, field.default])
    );
}
