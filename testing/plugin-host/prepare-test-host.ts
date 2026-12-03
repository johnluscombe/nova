import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Prepare a local host or download a specific successful Nova CI build. */
const temporary = await mkdtemp(path.join(tmpdir(), "nova-test-host-"));
const destination = path.resolve(".nova-host");
const stage = path.resolve(".nova-host-next");
try {
    await rm(stage, { recursive: true, force: true });
    const local = process.env.NOVA_TEST_HOST;
    if (local) {
        const root = path.resolve(local);
        const source = existsSync(path.join(root, "host.json"))
            ? root
            : path.join(root, ".plugin-test-host/host");
        await cp(source, stage, { recursive: true });
    } else {
        const repository =
            process.env.NOVA_GUI_REPOSITORY ?? "johnluscombe/nova";
        const run =
            process.env.NOVA_GUI_RUN_ID ??
            execFileSync(
                "gh",
                [
                    "run",
                    "list",
                    "--repo",
                    repository,
                    "--workflow",
                    "ci.yml",
                    "--branch",
                    "main",
                    "--status",
                    "success",
                    "--limit",
                    "1",
                    "--json",
                    "databaseId",
                    "--jq",
                    ".[0].databaseId"
                ],
                { encoding: "utf8" }
            ).trim();
        if (!/^\d+$/.test(run)) {
            throw new Error(
                "No successful Nova build found. Set NOVA_GUI_RUN_ID or NOVA_TEST_HOST."
            );
        }
        execFileSync(
            "gh",
            [
                "run",
                "download",
                run,
                "--repo",
                repository,
                "--name",
                "nova-plugin-test-host",
                "--dir",
                temporary
            ],
            { stdio: "inherit" }
        );
        await mkdir(stage, { recursive: true });
        execFileSync("tar", [
            "-xzf",
            path.join(temporary, "nova-plugin-test-host.tar.gz"),
            "-C",
            stage
        ]);
    }
    const manifest = JSON.parse(
        await readFile(path.join(stage, "host.json"), "utf8")
    );
    if (
        manifest.schemaVersion !== 2 ||
        !existsSync(path.join(stage, "app/electron-main.js"))
    ) {
        throw new Error(
            "This plugin requires a workspace-enabled Nova GUI test host (schema 2). Rebuild Nova locally or download a newer successful CI run."
        );
    }
    await rm(destination, { recursive: true, force: true });
    await rename(stage, destination);
    console.log(
        `Nova GUI ${manifest.commit}; Electron ${manifest.electron}; Playwright ${manifest.playwright}`
    );
} finally {
    await rm(temporary, { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
}
