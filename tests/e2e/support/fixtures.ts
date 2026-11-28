import {
    test as base,
    expect,
    _electron as electron,
    type ElectronApplication
} from "@playwright/test";
import { createRequire } from "node:module";
import { mkdtemp, rm, mkdir, writeFile, cp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ClassificationPolicy } from "../../../src/types/classification";
import { collectCoverage } from "./coverage";

const requireElectron = createRequire(
    path.resolve("src-electron/package.json")
);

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

    /** Install repository optional families into the test profile, as a user would. */
    optionalPlugins: boolean;

    /** Test-only startup policy supplied by the isolated Electron entry. */
    classificationPolicy: ClassificationPolicy | undefined;

    /** Temporary application profile directory removed after the test. */
    profile: string;

    /** Electron instance owned and closed by the fixture. */
    application: ElectronApplication;
};

export const test = base.extend<ElectronFixtures>({
    pluginFiles: [{}, { option: true }],
    optionalPlugins: [true, { option: true }],
    classificationPolicy: [undefined, { option: true }],
    profile: async (
        { pluginFiles, optionalPlugins, classificationPolicy },
        use
    ) => {
        const profile = await mkdtemp(path.join(tmpdir(), "nova-e2e-"));

        try {
            if (classificationPolicy) {
                await writeFile(
                    path.join(profile, "classification-test.json"),
                    JSON.stringify(classificationPolicy)
                );
            }
            if (optionalPlugins) {
                const source = path.resolve("plugins");
                for (const entry of await readdir(source, {
                    withFileTypes: true
                })) {
                    if (!entry.isDirectory()) {
                        continue;
                    }
                    await cp(
                        path.join(source, entry.name),
                        path.join(profile, "plugins", entry.name),
                        {
                            recursive: true,
                            filter: file =>
                                !file.split(path.sep).includes("__pycache__")
                        }
                    );
                }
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
                args: [path.resolve("tests/e2e/support/electron-entry.ts")],
                cwd: path.resolve("dist/electron/UnPackaged"),
                env: Object.fromEntries(
                    Object.entries(env).filter(
                        (entry): entry is [string, string] =>
                            entry[1] !== undefined
                    )
                )
            });

            try {
                await use(application);
            } finally {
                try {
                    await collectCoverage(application);
                } finally {
                    await application.close();
                }
            }
        },
        { auto: true }
    ]
});

export { expect };
