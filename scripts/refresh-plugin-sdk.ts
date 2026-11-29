/** Build the adjacent SDK and refresh Nova's pinned, unpublished development archive. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const sdk = path.resolve(
    process.argv[2] ?? path.join(root, "../nova-plugin-sdk")
);
const manifest = JSON.parse(
    readFileSync(path.join(sdk, "package.json"), "utf8")
);
if (manifest.name !== "@nova/plugin-sdk") {
    throw new Error("Expected the @nova/plugin-sdk repository.");
}
const npm = process.env.npm_execpath;
if (!npm) {
    throw new Error("Run this script using npm run sdk:refresh.");
}
execFileSync(process.execPath, [npm, "test"], { cwd: sdk, stdio: "inherit" });
execFileSync(
    process.execPath,
    [npm, "pack", "--pack-destination", path.join(root, "vendor")],
    {
        cwd: sdk,
        stdio: "inherit"
    }
);
execFileSync(
    process.execPath,
    [
        npm,
        "install",
        "--save-dev",
        `./vendor/nova-plugin-sdk-${manifest.version}.tgz`,
        "--ignore-scripts"
    ],
    { cwd: root, stdio: "inherit" }
);
