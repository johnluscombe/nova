import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
// Test-only entry: isolate preferences before the production main module starts.
import { app, dialog } from "electron";
import { discardWorkspacePrompts } from "../../../testing/plugin-host/dialogs.ts";

const profile = process.env.NOVA_TEST_PROFILE;

if (!profile) {
    throw new Error(
        "NOVA_TEST_PROFILE is required for the Electron test entry."
    );
}

// Electron exposes this startup helper at runtime but omits it from its declarations.
(app as typeof app & { setAppPath(path: string): void }).setAppPath(
    process.cwd()
);
app.setPath("userData", profile);
// Tests may explicitly override this default to exercise Save or Cancel.
discardWorkspacePrompts(dialog);
// This test-only entry is never packaged. Inject fixture policy without writing machine-level files
// or introducing a production policy-path override.
const testPolicyFile = path.join(profile, "classification-test.json");
if (existsSync(testPolicyFile)) {
    const policy = JSON.parse(readFileSync(testPolicyFile, "utf8"));
    app.on("web-contents-created", (_event, contents) => {
        contents.on("did-start-navigation", () => {
            contents.ipc.removeAllListeners("classification:policy");
            /**
             * Return this isolated test profile's classification policy.
             * @param event - Synchronous invocation receiving the test policy.
             */
            contents.ipc.on("classification:policy", event => {
                event.returnValue = policy;
            });
        });
    });
}
void import(pathToFileURL(path.resolve("electron-main.js")).href);
