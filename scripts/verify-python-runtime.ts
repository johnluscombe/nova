import { execFileSync } from "node:child_process";
import {
    existsSync,
    readFileSync,
    readdirSync,
    mkdtempSync,
    rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
/** Smoke-test relocated runtime dependencies and real worker commands without system Python. */
import { ngaReaderDirectory } from "./application-bundle.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

/**
 * Locate the resources directory inside a host-native Packager output.
 *
 * @param directory - Local directory containing the relevant source or
 * generated files.
 * @param depth - Depth used by packaged resources.
 * @returns Locate the resources directory inside a host-native Packager
 * output.
 */
function packagedResources(directory: string, depth = 0): string | undefined {
    if (existsSync(path.join(directory, "python/nova-runtime.json"))) {
        return directory;
    }
    if (depth > 5) {
        return undefined;
    }
    for (const item of readdirSync(directory, { withFileTypes: true })) {
        if (item.isDirectory()) {
            const found = packagedResources(
                path.join(directory, item.name),
                depth + 1
            );
            if (found) {
                return found;
            }
        }
    }
}

const packaged = process.argv.includes("--packaged");
const resources = packaged
    ? packagedResources(path.join(root, "dist/electron/Packaged"))
    : undefined;
if (packaged && !resources) {
    throw new Error("Packaged Python runtime was not found");
}
const runtime = resources
    ? path.join(resources, "python")
    : path.resolve(
          process.argv.slice(2).find(argument => !argument.startsWith("--")) ??
              path.join(root, ".runtime/python")
      );
const metadata = JSON.parse(
    readFileSync(path.join(runtime, "nova-runtime.json"), "utf8")
);
if (metadata.platform !== process.platform || metadata.arch !== process.arch) {
    throw new Error("Runtime architecture does not match the host");
}
const python = path.join(
    runtime,
    process.platform === "win32" ? "python.exe" : "bin/python3"
);
const worker = path.join(
    resources
        ? path.join(resources, "app/electron-assets")
        : path.join(root, "src-electron/electron-assets"),
    "scientific/backend/reader.py"
);
const temporary = mkdtempSync(path.join(tmpdir(), "nova-runtime-check-"));
const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: "",
    PYTHONNOUSERSITE: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    MPLCONFIGDIR: temporary
};
delete env.PYTHONHOME;
delete env.PYTHONPATH;
try {
    execFileSync(
        python,
        [
            "-c",
            "import sys, pathlib, rasterio, numpy, PIL, h5py, scipy, pydantic, scientific_io_core, scientific_io_raster, scientific_io_arrays; root=pathlib.Path(sys.argv[1]).resolve(); assert pathlib.Path(sys.prefix).resolve()==root, (sys.prefix, root); assert all(pathlib.Path(module.__file__).resolve().is_relative_to(root) for module in (rasterio,numpy,PIL,h5py,scipy,pydantic,scientific_io_core,scientific_io_raster,scientific_io_arrays)); assert pydantic.__version__.startswith('2.'); print('Private dependencies verified inside relocated runtime')\nwith rasterio.Env() as env:\n    assert 'JP2OpenJPEG' in env.drivers(), 'JPEG 2000 decoder is missing'",
            runtime
        ],
        { env, cwd: temporary, stdio: "inherit" }
    );
    const dataWorker = path.resolve(
        path.dirname(worker),
        "../../plugins/raster/backend/data_import_worker.py"
    );
    for (const sample of [
        "numeric/matrix.npy",
        "numeric/arrays.npz",
        "numeric/classic.mat",
        "numeric/v73.mat",
        "numeric/datasets.h5",
        "numeric/columns.csv"
    ]) {
        const description = JSON.parse(
            execFileSync(
                python,
                [
                    dataWorker,
                    path.dirname(worker),
                    path.join(root, "examples/data", sample),
                    "null"
                ],
                {
                    env,
                    cwd: temporary,
                    encoding: "utf8",
                    maxBuffer: 1024 * 1024
                }
            )
        );
        if (
            !description.datasets?.some(
                (dataset: { supported?: boolean }) => dataset.supported
            )
        ) {
            throw new Error(`Runtime could not inspect ${sample}`);
        }
    }
    for (const sample of [
        "geotiff/synthetic-geotiff.tif",
        "geotiff/synthetic-cog.tif",
        "envi/envi-demo.hdr",
        "raster/intensity-16bit.tif",
        "jpeg2000/rgb.jp2",
        "jpeg2000/georeferenced-uint16.jp2",
        "jpeg2000/raw.j2k"
    ]) {
        const output = execFileSync(
            python,
            [worker, path.join(root, "examples/data", sample)],
            {
                env,
                cwd: temporary,
                encoding: "utf8",
                maxBuffer: 16 * 1024 * 1024
            }
        );
        const result = JSON.parse(output);
        if (!(result.width > 0 && result.height > 0 && result.previewDataUrl)) {
            throw new Error(`Invalid preview: ${sample}`);
        }
        console.log(`Verified ${sample}`);
    }
    if (metadata.bundle === "nga") {
        const directory = resources
            ? path.join(
                  resources,
                  "app/electron-assets/plugins/nga-imagery-reader"
              )
            : ngaReaderDirectory(root);
        const manifest = JSON.parse(
            readFileSync(path.join(directory, "plugin.json"), "utf8")
        );
        if (
            manifest.id !== "nova.nga-imagery-reader" ||
            (packaged && manifest.parameters.managedDependencies !== false)
        ) {
            throw new Error("NGA bundle is missing its preconfigured reader");
        }
        for (const sample of [
            "sicd/synthetic-v1.3.0.sicd",
            "sidd/synthetic-v3-mono8.sidd",
            "cphd/synthetic-v1.1.0.cphd",
            "crsd/synthetic-sar-cf8.crsd"
        ]) {
            const result = JSON.parse(
                execFileSync(
                    python,
                    [
                        path.join(directory, "backend/runtime.py"),
                        path.dirname(worker),
                        path.join(
                            root,
                            "node_modules/@nova/nga-imagery-reader/examples/data",
                            sample
                        )
                    ],
                    {
                        env,
                        cwd: temporary,
                        encoding: "utf8",
                        maxBuffer: 16 * 1024 * 1024
                    }
                )
            );
            if (
                !(
                    result.width > 0 &&
                    result.height > 0 &&
                    result.previewDataUrl
                )
            ) {
                throw new Error(`Invalid NGA preview: ${sample}`);
            }
            console.log(`Verified bundled NGA reader: ${sample}`);
        }
    }
} finally {
    rmSync(temporary, { recursive: true, force: true });
}
