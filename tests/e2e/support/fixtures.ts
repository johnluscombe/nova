import { existsSync } from "node:fs";
import { mkdtemp, rm, mkdir, writeFile, cp, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
    test as base,
    expect,
    _electron as electron,
    type ElectronApplication
} from "@playwright/test";
import type { ClassificationPolicy } from "../../../src/types/classification";
import { closeTestApplication } from "../../../testing/plugin-host/dialogs";
import { waitForMainWindow } from "../../../testing/plugin-host/windows";
import { collectCoverage } from "./coverage";

const requireElectron = createRequire(
    path.resolve("src-electron/package.json")
);

// Shared analysis tests generate fixtures through the owning reader package.
process.env.NOVA_SCIENTIFIC_TOOLKIT = path.resolve(
    "src-electron/electron-assets/scientific/backend"
);
process.env.PYTHONPATH = [
    path.resolve("tests/unit/python"),
    path.resolve("node_modules/@nova/nga-imagery-reader/tests/python"),
    process.env.PYTHONPATH
]
    .filter(Boolean)
    .join(path.delimiter);

/**
 * Shared end-to-end fixtures for an isolated Electron profile, its plugin
 * files, and the running application.
 */
type ElectronFixtures = {
    /**
     * Relative plugin filenames and contents installed in the temporary
     * profile.
     */
    pluginFiles: Record<string, string>;

    /** Install the separately packaged NGA reader only for integration tests. */
    ngaReader: boolean;

    /** Install the separately packaged NASA reader for integration tests. */
    nasaReader: boolean;

    /** Install the separately packaged NISAR reader for integration tests. */
    nisarReader: boolean;

    /** Install the separately packaged Capella reader for integration tests. */
    capellaReader: boolean;

    /** Test-only startup policy supplied by the isolated Electron entry. */
    classificationPolicy: ClassificationPolicy | undefined;

    /** Temporary application profile directory removed after the test. */
    profile: string;

    /** Electron instance owned and closed by the fixture. */
    application: ElectronApplication;
};

export const test = base.extend<ElectronFixtures>({
    pluginFiles: [{}, { option: true }],
    ngaReader: [true, { option: true }],
    nasaReader: [true, { option: true }],
    nisarReader: [true, { option: true }],
    capellaReader: [true, { option: true }],
    classificationPolicy: [undefined, { option: true }],
    profile: async (
        {
            pluginFiles,
            classificationPolicy,
            ngaReader,
            nasaReader,
            nisarReader,
            capellaReader
        },
        use
    ) => {
        const profile = await mkdtemp(path.join(tmpdir(), "nova-e2e-"));

        try {
            for (const [enabled, name, interpreter] of [
                [
                    ngaReader,
                    "nga-imagery-reader",
                    process.env.NOVA_NGA_TEST_PYTHON
                ],
                [
                    nasaReader,
                    "nasa-airborne-sar-reader",
                    process.env.NOVA_NASA_TEST_PYTHON
                ],
                [
                    nisarReader,
                    "nisar-reader",
                    process.env.NOVA_NISAR_TEST_PYTHON
                ],
                [
                    capellaReader,
                    "capella-reader",
                    process.env.NOVA_CAPELLA_TEST_PYTHON
                ]
            ] as const) {
                if (!enabled) {
                    continue;
                }
                const destination = path.join(profile, "plugins", name);
                await cp(
                    path.resolve(`node_modules/@nova/${name}/dist`),
                    destination,
                    { recursive: true }
                );
                const manifest = JSON.parse(
                    await readFile(
                        path.join(destination, "plugin.json"),
                        "utf8"
                    )
                );
                const configured = path.join(
                    homedir(),
                    ".nova",
                    process.platform === "win32"
                        ? "Scripts/python.exe"
                        : "bin/python3"
                );
                manifest.parameters.python =
                    interpreter ??
                    process.env.NOVA_TEST_PYTHON ??
                    (existsSync(configured) ? configured : "python3");
                manifest.parameters.managedDependencies = false;
                await writeFile(
                    path.join(destination, "plugin.json"),
                    JSON.stringify(manifest)
                );
            }
            // Keep the built-in reader on the same explicit test interpreter as
            // optional readers, without changing bundled assets or user settings.
            if (process.env.NOVA_TEST_PYTHON) {
                const original = path.resolve(
                    "dist/electron/UnPackaged/electron-assets/plugins/raster"
                );
                const destination = path.join(profile, "plugins", "raster");
                const manifest = JSON.parse(
                    await readFile(path.join(original, "plugin.json"), "utf8")
                );
                manifest.parameters.python = process.env.NOVA_TEST_PYTHON;
                await mkdir(destination, { recursive: true });
                await writeFile(
                    path.join(destination, "plugin.json"),
                    JSON.stringify(manifest)
                );
                await writeFile(
                    path.join(destination, manifest.main),
                    "export { default } from " +
                        JSON.stringify(
                            pathToFileURL(path.join(original, manifest.main))
                                .href
                        ) +
                        ";\n"
                );
            }

            if (classificationPolicy) {
                await writeFile(
                    path.join(profile, "classification-test.json"),
                    JSON.stringify(classificationPolicy)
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
                executablePath: requireElectron("electron") as string,
                args: [
                    path.resolve("tests/e2e/support/electron-entry.ts"),
                    "--no-splash"
                ],
                cwd: path.resolve("dist/electron/UnPackaged"),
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
                try {
                    await collectCoverage(application);
                } finally {
                    await closeTestApplication(application);
                }
            }
        },
        { auto: true }
    ]
});

export { expect };
