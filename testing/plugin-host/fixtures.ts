import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    test as base,
    expect,
    _electron as electron,
    type ElectronApplication
} from "@playwright/test";
import { closeTestApplication } from "./dialogs.ts";
import { waitForMainWindow } from "./windows.ts";

const host = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requirePlugin = createRequire(path.resolve("package.json"));
const versions = JSON.parse(readFileSync(path.join(host, "host.json"), "utf8"));
for (const [name, expected] of [
    ["electron", versions.electron],
    ["@playwright/test", versions.playwright]
]) {
    if (requirePlugin(`${name}/package.json`).version !== expected) {
        throw new Error(
            `Nova test host requires ${name}@${expected}. Update the plugin's devDependencies to match .nova-host/host.json.`
        );
    }
}
const configured = path.join(
    homedir(),
    ".nova",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python3"
);

/** Interpreter shared by the UI plugin and generated Python fixtures. */
export const python =
    process.env.NOVA_TEST_PYTHON ??
    (existsSync(configured) ? configured : "python3");

// Python fixture subprocesses use the exact toolkit shipped with the GUI under test.
process.env.NOVA_SCIENTIFIC_TOOLKIT ??= path.join(host, "scientific/backend");
process.env.PYTHONPATH = [path.resolve("tests/python"), process.env.PYTHONPATH]
    .filter(Boolean)
    .join(path.delimiter);

/** Isolated plugin installations and the application they are tested against. */
type PluginFixtures = {
    /** Built plugin directories, including any explicit reader dependencies. */
    pluginDirectories: string[];

    /** Additional test-only plugin files relative to the profile plugin directory. */
    pluginFiles: Record<string, string>;

    /** Per-test profile; never reads or changes the user's installed plugins. */
    profile: string;

    /** Running Nova GUI from the downloaded or locally prepared host. */
    application: ElectronApplication;
};

export const test = base.extend<PluginFixtures>({
    pluginDirectories: [[path.resolve("dist")], { option: true }],
    pluginFiles: [{}, { option: true }],
    profile: async ({ pluginDirectories, pluginFiles }, use) => {
        const profile = await mkdtemp(path.join(tmpdir(), "nova-plugin-e2e-"));
        try {
            for (const directory of pluginDirectories) {
                const manifest = JSON.parse(
                    await readFile(path.join(directory, "plugin.json"), "utf8")
                );
                const destination = path.join(profile, "plugins", manifest.id);
                await cp(directory, destination, { recursive: true });
                if (manifest.parameters && "python" in manifest.parameters) {
                    manifest.parameters.python = python;
                    manifest.parameters.managedDependencies = false;
                }
                await writeFile(
                    path.join(destination, "plugin.json"),
                    JSON.stringify(manifest)
                );
            }
            for (const [name, content] of Object.entries(pluginFiles)) {
                const file = path.join(profile, "plugins", name);
                await mkdir(path.dirname(file), { recursive: true });
                await writeFile(file, content);
            }
            await use(profile);
        } finally {
            await rm(profile, { recursive: true, force: true });
        }
    },
    application: [
        async ({ profile }, use) => {
            const env: NodeJS.ProcessEnv = {
                ...process.env,
                NOVA_TEST_PROFILE: profile
            };
            delete env.ELECTRON_RUN_AS_NODE;
            const application = await electron.launch({
                executablePath: requirePlugin("electron") as string,
                args: [
                    path.join(host, "testing/electron-entry.ts"),
                    "--no-splash"
                ],
                cwd: path.join(host, "app"),
                env: Object.fromEntries(
                    Object.entries(env).filter(
                        (entry): entry is [string, string] =>
                            entry[1] !== undefined
                    )
                )
            });
            try {
                await waitForMainWindow(application);
                await use(application);
            } finally {
                await closeTestApplication(application);
            }
        },
        { auto: true }
    ]
});

export { expect };
