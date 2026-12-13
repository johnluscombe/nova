import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    cpSync,
    realpathSync,
    readdirSync,
    existsSync,
    readFileSync,
    mkdirSync,
    mkdtempSync,
    writeFileSync,
    renameSync,
    rmSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
/** Prepare a relocatable, host-native scientific Python runtime for application packaging. */
import { applicationBundle, bundleRequirements } from "./application-bundle.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const release = "20261124";
const version = "3.12.16";

/** Upstream install-only archives, pinned by release and SHA-256. */
const distributions: Record<string, { target: string; sha256: string }> = {
    "darwin-arm64": {
        target: "aarch64-apple-darwin",
        sha256: "431b99a9c2cdd37ad9b06e425be0e520d2dbce0552abe454257abef592fe3634"
    },
    "darwin-x64": {
        target: "x86_64-apple-darwin",
        sha256: "ccce24cfd3f56f62561d2c9480fcc567ca3a9bac68450cd73e11aeb631befa1f"
    },
    "linux-arm64": {
        target: "aarch64-unknown-linux-gnu",
        sha256: "2e6b3576f96d5b8861e4c265ea6db3d19eb24027bbd6c22f044544989444b20b"
    },
    "linux-x64": {
        target: "x86_64-unknown-linux-gnu",
        sha256: "6774c7f49ee21c1723f7ac91961a5bf9f3ee3ae6e4d82ff58bd358958b546461"
    },
    "win32-x64": {
        target: "x86_64-pc-windows-msvc",
        sha256: "8152ff5b6c6c044ddbbaa3531dda59cb9ce5bd6cb670d4c9ac2e3ab91afa8778"
    }
};

/**
 * Materialize internal aliases because Packager's resource copy makes symlinks
 * absolute.
 *
 * @param runtime - Resolved Python interpreter and environment.
 * @param directory - Local directory containing the relevant source or
 * generated files.
 */
export function materializeRuntimeLinks(runtime: string, directory = runtime) {
    const root = realpathSync(runtime);
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) {
            const target = realpathSync(file);
            const relative = path.relative(root, target);
            if (relative.startsWith("..") || path.isAbsolute(relative)) {
                throw new Error(
                    `Python runtime link escapes its distribution: ${file}`
                );
            }
            rmSync(file);
            cpSync(target, file, { recursive: true, dereference: true });
        } else if (entry.isDirectory()) {
            materializeRuntimeLinks(runtime, file);
        }
    }
}

/**
 * Download, verify, and install wheels using the bundled interpreter, never
 * system Python.
 *
 * @returns Download, verify, and install wheels using the bundled interpreter,
 * never system Python.
 */
export async function preparePythonRuntime() {
    const key = `${process.platform}-${process.arch}`;
    const distribution = distributions[key];
    if (!distribution) {
        throw new Error(`No bundled Python distribution configured for ${key}`);
    }
    const bundle = applicationBundle();
    const requirements = ["../scientific", "raster"].map(name =>
        path.join(
            root,
            "src-electron/electron-assets/plugins",
            name,
            "backend",
            "requirements.txt"
        )
    );
    requirements.push(...bundleRequirements(root, bundle));
    const fingerprint = createHash("sha256")
        .update(JSON.stringify({ key, release, version, distribution }))
        .update(requirements.map(file => readFileSync(file, "utf8")).join("\n"))
        .digest("hex");
    const directory = path.join(root, ".runtime");
    const output = path.join(directory, "python");
    const marker = path.join(output, "nova-runtime.json");
    if (
        existsSync(marker) &&
        JSON.parse(readFileSync(marker, "utf8")).fingerprint === fingerprint
    ) {
        materializeRuntimeLinks(output);
        return output;
    }
    mkdirSync(directory, { recursive: true });
    const staging = mkdtempSync(path.join(directory, "prepare-"));
    try {
        const name = `cpython-${version}+${release}-${distribution.target}-install_only.tar.gz`;
        console.log(`Downloading standalone Python ${version} for ${key}`);
        const response = await fetch(
            `https://github.com/astral-sh/python-build-standalone/releases/download/${release}/${encodeURIComponent(name)}`
        );
        if (!response.ok) {
            throw new Error(`Python download failed: HTTP ${response.status}`);
        }
        const archive = Buffer.from(await response.arrayBuffer());
        if (
            createHash("sha256").update(archive).digest("hex") !==
            distribution.sha256
        ) {
            throw new Error("Python archive checksum mismatch");
        }
        const archivePath = path.join(staging, "python.tar.gz");
        writeFileSync(archivePath, archive);
        execFileSync("tar", ["-xzf", archivePath, "-C", staging], {
            stdio: "inherit"
        });
        const runtime = path.join(staging, "python");
        const python = path.join(
            runtime,
            process.platform === "win32" ? "python.exe" : "bin/python3"
        );
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            PYTHONNOUSERSITE: "1",
            PYTHONDONTWRITEBYTECODE: "1"
        };
        delete env.PYTHONPATH;
        delete env.PYTHONHOME;
        for (const requirement of requirements) {
            execFileSync(
                python,
                [
                    "-m",
                    "pip",
                    "install",
                    "--disable-pip-version-check",
                    "--no-compile",
                    "--only-binary=:all:",
                    "-r",
                    requirement
                ],
                { stdio: "inherit", env, cwd: path.dirname(requirement) }
            );
        }
        execFileSync(
            python,
            [
                "-c",
                "import rasterio, numpy, PIL, h5py, scipy, scientific_io_core, scientific_io_raster, scientific_io_arrays\nwith rasterio.Env() as env:\n    assert 'JP2OpenJPEG' in env.drivers(), 'JPEG 2000 decoder is missing'\nprint('Bundled Python dependencies verified')"
            ],
            { stdio: "inherit", env }
        );
        const packages = execFileSync(python, ["-m", "pip", "freeze"], {
            env,
            encoding: "utf8"
        });
        writeFileSync(
            path.join(runtime, "nova-runtime.json"),
            JSON.stringify(
                {
                    fingerprint,
                    bundle,
                    platform: process.platform,
                    arch: process.arch,
                    version,
                    release,
                    sha256: distribution.sha256,
                    packages: packages.trim().split(/\r?\n/)
                },
                null,
                2
            )
        );
        materializeRuntimeLinks(runtime);
        // This directory is generated build output; never replace a user's environment.
        rmSync(output, { recursive: true, force: true });
        renameSync(runtime, output);
        console.log(`Prepared ${output}`);
        return output;
    } finally {
        rmSync(staging, { recursive: true, force: true });
    }
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    await preparePythonRuntime();
}
