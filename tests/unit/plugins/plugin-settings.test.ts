import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect } from "vitest";
import type { PluginSettings } from "@nova/plugin-sdk";
import { ImagePlugins } from "../../../src-electron/image-plugins";
import {
    validatePluginSettings,
    validateSettingsValues,
    settingsDefaults
} from "../../../src/types/plugin-settings";

const settings: PluginSettings = {
    tabs: [
        {
            id: "algorithm",
            label: "Algorithm",
            groups: [
                {
                    id: "output",
                    label: "Output",
                    fields: [
                        {
                            key: "size",
                            label: "Size",
                            type: "number",
                            default: 128,
                            min: 64,
                            max: 512,
                            integer: true
                        },
                        {
                            key: "mode",
                            label: "Mode",
                            type: "select",
                            default: "hann",
                            options: [
                                { label: "Hann", value: "hann" },
                                { label: "Uniform", value: "uniform" }
                            ]
                        },
                        {
                            key: "enabled",
                            label: "Enabled",
                            type: "boolean",
                            default: false
                        },
                        {
                            key: "output",
                            label: "Output path",
                            type: "file",
                            default: ""
                        }
                    ]
                }
            ]
        }
    ]
};

test("schemas reject duplicates, reserved service keys, invalid defaults and choices", () => {
    expect(validatePluginSettings(settings)).toEqual(settings);
    for (const change of [
        { key: "python" },
        { key: "size", default: 1 },
        { default: Infinity },
        { min: 1000 },
        { step: 0 },
        { integer: "yes" }
    ]) {
        const schema = structuredClone(settings);
        Object.assign(schema.tabs[0]!.groups[0]!.fields[0]!, change);
        expect(() => validatePluginSettings(schema)).toThrow();
    }
    const duplicate = structuredClone(settings);
    duplicate.tabs.push(...duplicate.tabs);
    expect(() => validatePluginSettings(duplicate)).toThrow(/duplicate/);
    const choices = structuredClone(settings);
    choices.tabs[0]!.groups[0]!.fields[1]!.options!.push({
        label: "Duplicate",
        value: "hann"
    });
    expect(() => validatePluginSettings(choices)).toThrow(/choices/);
});

test("drafts enforce types, bounds, exact keys and enum membership without coercion", () => {
    const defaults = settingsDefaults(settings);
    expect(validateSettingsValues(settings, defaults)).toEqual(defaults);
    for (const change of [
        { size: "128" },
        { size: 127.5 },
        { size: 513 },
        { mode: "other" },
        { enabled: "false" },
        { extra: 1 },
        { output: "bad\0path" }
    ]) {
        expect(() =>
            validateSettingsValues(settings, { ...defaults, ...change })
        ).toThrow();
    }
    expect(() => validateSettingsValues(settings, {})).toThrow();
});

test("saved settings reach the next action, survive reload, and never rewrite the manifest", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-settings-"));
    try {
        const plugin = path.join(directory, "demo");
        await mkdir(plugin);
        const manifest = JSON.stringify({
            apiVersion: 1,
            id: "demo",
            name: "Demo",
            main: "index.ts",
            extensions: [],
            parameters: { hidden: "kept" },
            settings,
            ribbon: {
                tabs: [
                    {
                        id: "demo",
                        label: "Demo",
                        groups: [
                            {
                                id: "demo",
                                label: "Demo",
                                buttons: [{ id: "inspect", label: "Inspect" }]
                            }
                        ]
                    }
                ]
            }
        });
        await writeFile(path.join(plugin, "plugin.json"), manifest);
        await writeFile(
            path.join(plugin, "index.ts"),
            "export default { executeRibbonAction(_id, _context, parameters) { return { message: JSON.stringify(parameters) }; } };"
        );
        const host = new ImagePlugins(directory);
        expect((await host.reload()).errors).toEqual([]);
        const values = {
            ...settingsDefaults(settings),
            size: 256,
            enabled: true
        };
        await host.saveSettings({ demo: values });
        const result = await host.executeRibbonAction("demo", "inspect", {
            workspacePath: null
        });
        expect(JSON.parse(result.message!)).toMatchObject({
            ...values,
            hidden: "kept"
        });
        const restarted = new ImagePlugins(directory);
        expect((await restarted.reload()).plugins[0]!.parameters).toMatchObject(
            values
        );
        expect(await readFile(path.join(plugin, "plugin.json"), "utf8")).toBe(
            manifest
        );
        expect(host.settingsPathKind("demo", "output")).toBe("file");
        expect(() => host.settingsPathKind("demo", "size")).toThrow();
        const before = await readFile(
            path.join(directory, ".settings.json"),
            "utf8"
        );
        await expect(
            host.saveSettings({ demo: { ...values, size: -1 } })
        ).rejects.toThrow();
        await expect(host.saveSettings({ missing: values })).rejects.toThrow();
        expect(
            await readFile(path.join(directory, ".settings.json"), "utf8")
        ).toBe(before);
        await host.saveSettings({ demo: settingsDefaults(settings) });
        expect(
            JSON.parse(
                await readFile(path.join(directory, ".settings.json"), "utf8")
            ).plugins.demo
        ).toEqual({});
        await writeFile(
            path.join(directory, ".settings.json"),
            '{"version":1,"plugins":{"demo":{"size":-1,"mode":"uniform"}}}'
        );
        const recovered = await host.reload();
        expect(recovered.plugins[0]!.parameters).toMatchObject({
            size: 128,
            mode: "uniform"
        });
        expect(recovered.errors).toHaveLength(1);
        await writeFile(path.join(directory, ".settings.json"), "broken JSON");
        expect((await host.reload()).plugins[0]!.parameters!.size).toBe(128);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("a settings-only plugin loads and failed preference writes do not change live parameters", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-settings-only-"));
    try {
        const folder = path.join(directory, "preferences");
        await mkdir(folder);
        await writeFile(
            path.join(folder, "plugin.json"),
            JSON.stringify({
                apiVersion: 1,
                id: "preferences",
                name: "Preferences",
                main: "index.ts",
                extensions: [],
                settings
            })
        );
        await writeFile(path.join(folder, "index.ts"), "export default {};");
        const host = new ImagePlugins(directory);
        expect((await host.reload()).errors).toEqual([]);
        await mkdir(path.join(directory, ".settings.json"));
        await expect(
            host.saveSettings({
                preferences: { ...settingsDefaults(settings), size: 256 }
            })
        ).rejects.toThrow();
        expect(host.status.plugins[0]!.parameters!.size).toBe(128);
        const { readdir } = await import("node:fs/promises");
        expect(await readdir(directory)).not.toContain(".settings.json.tmp");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("settings schemas bound tab and group collections and reject duplicate select values", () => {
    expect(() => validatePluginSettings({ tabs: [] })).toThrow("settings tabs");
    const duplicateGroup = structuredClone(settings);
    duplicateGroup.tabs[0]!.groups.push(
        structuredClone(duplicateGroup.tabs[0]!.groups[0]!)
    );
    expect(() => validatePluginSettings(duplicateGroup)).toThrow(
        "settings group"
    );
    const duplicateOption = structuredClone(settings);
    const field = duplicateOption.tabs[0]!.groups[0]!.fields[1]!;
    field.options!.push({ ...field.options![0]! });
    expect(() => validatePluginSettings(duplicateOption)).toThrow(
        "settings choices"
    );
});
