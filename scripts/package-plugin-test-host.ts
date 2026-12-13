import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Package a plain GUI build and a portable Playwright harness for plugin repos. */
process.chdir(path.resolve(import.meta.dirname, ".."));
const root = path.resolve(".plugin-test-host");
const host = path.join(root, "host");
await rm(root, { recursive: true, force: true });
await mkdir(host, { recursive: true });
const copyOptions = {
    recursive: true,
    filter: (source: string) =>
        !source.split(path.sep).includes("__pycache__") &&
        !source.endsWith(".pyc")
};
await cp("dist/electron/UnPackaged", path.join(host, "app"), copyOptions);
await cp("testing/plugin-host", path.join(host, "testing"), {
    recursive: true
});
await cp(
    "src-electron/electron-assets/scientific",
    path.join(host, "scientific"),
    copyOptions
);
for (const family of ["raster", "vector"]) {
    await cp(
        `examples/data/${family}`,
        path.join(host, "examples/data", family),
        { recursive: true }
    );
}
const electron = JSON.parse(
    await readFile("src-electron/package-lock.json", "utf8")
).packages["node_modules/electron"].version;
const playwright = JSON.parse(await readFile("package-lock.json", "utf8"))
    .packages["node_modules/@playwright/test"].version;
await writeFile(
    path.join(host, "host.json"),
    JSON.stringify(
        {
            schemaVersion: 2,
            capabilities: [
                "plugin-ui-v1",
                "plugin-ui-commands-v1",
                "plugin-data-directory-v1"
            ],
            commit: execFileSync("git", ["rev-parse", "HEAD"], {
                encoding: "utf8"
            }).trim(),
            electron,
            playwright
        },
        null,
        2
    )
);
execFileSync("tar", [
    "-czf",
    path.join(root, "nova-plugin-test-host.tar.gz"),
    "-C",
    host,
    "."
]);
console.log(`Plugin GUI test host: ${host}`);
