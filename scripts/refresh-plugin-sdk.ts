/** Build the adjacent SDK and refresh local consumers' prerelease archives. */
import { execFileSync } from "node:child_process";
import {
    copyFileSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    existsSync
} from "node:fs";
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
mkdirSync(path.join(root, "vendor"), { recursive: true });
execFileSync(
    process.execPath,
    [npm, "pack", "--pack-destination", path.join(root, "vendor")],
    {
        cwd: sdk,
        stdio: "inherit"
    }
);
const archive = `nova-plugin-sdk-${manifest.version}.tgz`;
const packed = path.join(root, "vendor", archive);

// Keep local consumers on the same prerelease snapshot, even when the package
// version is unchanged. Installing the explicit archive refreshes its integrity.
for (const consumer of [
    root,
    path.resolve(root, "../nova-plugin-example"),
    path.resolve(root, "../nova-sar-processing"),
    path.resolve(root, "../nova-nga-imagery-reader"),
    path.resolve(root, "../nova-nasa-airborne-sar-reader"),
    path.resolve(root, "../nova-nisar-reader"),
    path.resolve(root, "../nova-capella-reader")
]) {
    const packagePath = path.join(consumer, "package.json");
    if (!existsSync(packagePath)) {
        continue;
    }
    const configuration = JSON.parse(readFileSync(packagePath, "utf8"));
    if (!configuration.devDependencies?.["@nova/plugin-sdk"]) {
        continue;
    }
    const vendor = path.join(consumer, "vendor");
    mkdirSync(vendor, { recursive: true });
    const target = path.join(vendor, archive);
    if (target !== packed) {
        copyFileSync(packed, target);
    }
    execFileSync(
        process.execPath,
        [
            npm,
            "install",
            "--save-dev",
            `./vendor/${archive}`,
            "--ignore-scripts"
        ],
        {
            cwd: consumer,
            stdio: "inherit"
        }
    );
    for (const file of readdirSync(vendor)) {
        if (/^nova-plugin-sdk-[\d.]+\.tgz$/.test(file) && file !== archive) {
            rmSync(path.join(vendor, file));
        }
    }
}
