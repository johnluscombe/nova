/** Smoke-test relocated runtime dependencies and real worker commands without system Python. */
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

const root = fileURLToPath(new URL("../", import.meta.url));

/** Locate the resources directory inside a host-native Packager output. */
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
const optionalPlugins = process.argv.includes("--optional-plugins");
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
delete env.NOVA_TEST_SCIENTIFIC_PLUGINS;
if (optionalPlugins) {
    env.NOVA_TEST_SCIENTIFIC_PLUGINS = path.join(root, "plugins");
}
delete env.PYTHONHOME;
delete env.PYTHONPATH;
try {
    execFileSync(
        python,
        [
            "-c",
            "import sys, pathlib, sarpy, sarkit, rasterio, h5py, numpy, PIL, lxml, scipy, matplotlib; root=pathlib.Path(sys.argv[1]).resolve(); assert pathlib.Path(sys.prefix).resolve()==root, (sys.prefix, root); assert all(pathlib.Path(module.__file__).resolve().is_relative_to(root) for module in (sarpy,sarkit,rasterio,h5py,numpy,PIL,lxml,scipy,matplotlib)); print('Private dependencies verified inside relocated runtime')",
            runtime
        ],
        { env, cwd: temporary, stdio: "inherit" }
    );
    for (const sample of [
        "uavsar/synthetic-polsar.ann",
        "radarsat/rs2/product.xml",
        "radarsat/rcm/metadata/product.xml",
        "cosmo-skymed/synthetic-csk-scs.h5",
        "cosmo-skymed/synthetic-csg-scs.h5",
        "terrasar/cosar-v1/TSX1_SAR__SSC___SM_S_SRA_20240101T000000_20240101T000001.xml",
        "terrasar/cosar-v2/TDX1_SAR__SSC___SM_S_SRA_20240101T000000_20240101T000001.xml",
        "palsar/alos-l1.1/LED-ALPSR000000000-P1.1__A",
        "palsar/alos2-l1.1/LED-ALOS2000000000-240101-UBSL1.1__A",
        "palsar/alos-l1.5/LED-ALPSR000000000-P1.5__A",
        "palsar/alos2-l1.5/LED-ALOS2000000000-240101-UBSL1.5__A",
        "sicd/point-target.sicd",
        "sidd/point-target.sidd",
        "cphd/point-target.cphd",
        "crsd/synthetic.crsd",
        "capella/synthetic-capella-slc.tif",
        "iceye/synthetic-iceye-slc.h5",
        "iceye/synthetic-iceye-complex-slc.tif",
        "nisar/nisar-demo-rslc.h5",
        "nisar/nisar-demo-gslc.h5",
        "nisar/nisar-demo-gcov.h5",
        "nisar/nisar-demo-rifg.h5",
        "nisar/nisar-demo-runw.h5",
        "nisar/nisar-demo-gunw.h5",
        "nisar/nisar-demo-gcov-compact.h5",
        "sentinel1/S1A_DEMO_GRD.SAFE/manifest.safe",
        "sentinel1/S1A_DEMO_SLC.SAFE/manifest.safe",
        "geotiff/synthetic-geotiff.tif",
        "geotiff/synthetic-cog.tif",
        "envi/envi-demo.hdr",
        "raster/intensity-16bit.tif"
    ]) {
        if (
            !optionalPlugins &&
            ![
                "sicd",
                "sidd",
                "cphd",
                "crsd",
                "capella",
                "uavsar",
                "geotiff",
                "envi",
                "raster"
            ].includes(sample.split("/")[0]!)
        ) {
            continue;
        }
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
} finally {
    rmSync(temporary, { recursive: true, force: true });
}
