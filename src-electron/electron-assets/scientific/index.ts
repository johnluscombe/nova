import { abortableProcess } from "./abortable-process.ts";
import type { ColorScale } from "../../../src/types/color-scale.ts";
import type { ImageCrop } from "../../../src/types/crop.ts";
import type { SiddSettings } from "../../../src/types/sidd.ts";
import { readFile, stat } from "node:fs/promises";
import type { FormationSettings } from "../../../src/types/formation.ts";
import type {
    PolygonPoint,
    RegionStatistics
} from "../../../src/types/region.ts";
import type { PixelData } from "../../../src/types/pixel.ts";
import type { Scaling } from "../../../src/types/scaling.ts";
import type { SliceData, SliceOrientation } from "../../../src/types/slice.ts";
import type { ImagePlugin } from "../../image-plugins.ts";
import type {
    PluginParameters,
    ImagePluginResult
} from "../../../src/types/image.ts";
import type { ExecFileOptionsWithStringEncoding } from "node:child_process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { resolvePythonRuntime } from "./backend/python-runtime.ts";
import path from "node:path";

// Worker resource limits; all timeouts are in milliseconds.
const WORKER_TIMEOUT_MS = 120_000;

const PROCESSING_TIMEOUT_MS = 600_000;

const WORKER_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

const WORKER_DIAGNOSTIC_MAX_CHARACTERS = 2000;

const FORMATION_MAX_PREVIEW_BYTES = 4 * 1024 * 1024;

/** Worker module resolved relative to the installed Scientific Imagery plugin. */
const WORKER_SCRIPT_PATH = "./backend/reader.py";

/** Persisted provenance marker and diagnostic sidecar suffix. */
const FORMATION_APPLICATION = "Nova CPU backprojection";

const FORMATION_PREVIEW_SUFFIX = ".formation.json";

/** Default numerical interpretation when a request does not specify scaling. */
const DEFAULT_SCALING = "amplitude";

/** Worker command arguments; values match reader.py. */
const WORKER_ARGUMENTS = {
    band: "--tiff-band",
    pixelLimit: "--max-tiff-pixels",
    display: "--display",
    scaling: "--scaling",
    slice: "--slice",
    pixel: "--pixel",
    region: "--region",
    crop: "--crop",
    export: "--export",
    probeVendor: "--probe-vendor",
    probeRadarsat: "--probe-radarsat",
    createSidd: "--create-sidd",
    formSicd: "--form-sicd"
} as const;

const execute = promisify(execFile);

/**
 * Injectable shell-free Python process runner returning the worker JSON
 * response on stdout.
 */
type Runner = (
    python: string,
    args: string[],
    options: ExecFileOptionsWithStringEncoding
) => Promise<{ stdout: string }>;

/**
 * Execute the configured Python worker using a shell-free argument array.
 *
 * @param extraArgs - Worker operation arguments placed after the source
 * path.
 * @param timeout - Operation timeout in milliseconds; long processing
 * operations opt into a larger limit.
 * @returns Parsed worker JSON. Library logging remains on stderr.
 * @throws Error for interpreter, timeout, worker-exit, or JSON-protocol
 * failures.
 */
async function executeReader(
    filePath: string,
    parameters: PluginParameters = {},
    run: Runner = execute,
    extraArgs: string[] = [],
    timeout = WORKER_TIMEOUT_MS
): Promise<unknown> {
    const { python, bundled } = resolvePythonRuntime(parameters.python);

    const maxTiffPixels = parameters.maxTiffPixels;
    const rasterBand = parameters.rasterBand;

    if (
        rasterBand !== undefined &&
        (typeof rasterBand !== "number" ||
            !Number.isSafeInteger(rasterBand) ||
            rasterBand < 1)
    ) {
        throw new Error("GeoTIFF band must be a positive integer.");
    }

    if (
        maxTiffPixels !== undefined &&
        (typeof maxTiffPixels !== "number" ||
            !Number.isSafeInteger(maxTiffPixels) ||
            maxTiffPixels < 0)
    ) {
        throw new Error(
            "Scientific Imagery's maxTiffPixels parameter must be a nonnegative safe integer (0 disables the limit)."
        );
    }

    const env: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONDONTWRITEBYTECODE: "1"
    };
    if (bundled) {
        delete env.PYTHONHOME;
        delete env.PYTHONPATH;
        env.PYTHONNOUSERSITE = "1";
        env.MPLCONFIGDIR = path.join(tmpdir(), "nova-matplotlib");
    }
    let stdout;

    try {
        ({ stdout } = await run(
            python,
            [
                fileURLToPath(new URL(WORKER_SCRIPT_PATH, import.meta.url)),
                filePath,
                ...extraArgs,
                ...(typeof parameters.scientificProviderDirectory === "string"
                    ? [
                          "--provider-directory",
                          parameters.scientificProviderDirectory
                      ]
                    : []),
                ...(rasterBand !== undefined
                    ? [WORKER_ARGUMENTS.band, String(rasterBand)]
                    : []),
                ...(maxTiffPixels !== undefined
                    ? [WORKER_ARGUMENTS.pixelLimit, String(maxTiffPixels)]
                    : [])
            ],
            {
                encoding: "utf8",
                timeout,
                maxBuffer: WORKER_MAX_OUTPUT_BYTES,
                windowsHide: true,
                env
            }
        ));
    } catch (cause) {
        const error = cause as NodeJS.ErrnoException & {
            killed?: boolean;

            stderr?: string;
        };

        if (error.code === "ENOENT") {
            throw new Error(
                `Scientific Imagery could not find Python interpreter ${JSON.stringify(python)}. Set parameters.python in plugin.json to an existing executable; see docs/scientific-imagery-plugin.md.`
            );
        }

        if (error.code === "EACCES") {
            throw new Error(
                `Scientific Imagery cannot execute Python interpreter ${JSON.stringify(python)}: permission denied.`
            );
        }

        if (error.killed) {
            throw new Error(
                timeout > WORKER_TIMEOUT_MS
                    ? "Scientific image processing exceeded the ten-minute time limit."
                    : "Scientific Imagery preview exceeded the two-minute time limit."
            );
        }

        const details = String(error.stderr || error.message).trim();
        const diagnostic =
            details.match(
                /Scientific Imagery could not read the image: ([\s\S]*)$/
            )?.[1] ?? details;

        throw new Error(
            `Scientific Imagery reader failed: ${diagnostic.slice(-WORKER_DIAGNOSTIC_MAX_CHARACTERS)}`
        );
    }

    let result;

    try {
        result = JSON.parse(stdout);
    } catch {
        throw new Error("Scientific Imagery reader returned invalid output.");
    }

    return result;
}

/**
 * Read and validate a scientific preview, then load any retained formation
 * diagnostic previews.
 */
export async function openScientificImage(
    filePath: string,
    parameters: PluginParameters = {},
    run: Runner = execute,
    scaling?: Scaling,
    colorScale?: ColorScale,
    onProgress?: (percent: number) => void
): Promise<ImagePluginResult> {
    const result = (await executeReader(
        filePath,
        parameters,
        onProgress
            ? abortableProcess(
                  new AbortController().signal,
                  onProgress,
                  "NOVA_LOAD_PROGRESS:"
              )
            : run,
        colorScale
            ? [
                  WORKER_ARGUMENTS.display,
                  scaling ?? DEFAULT_SCALING,
                  JSON.stringify(colorScale)
              ]
            : scaling
              ? [WORKER_ARGUMENTS.scaling, scaling]
              : []
    )) as ImagePluginResult;

    if (
        !result ||
        !Number.isSafeInteger(result.width) ||
        (result.width ?? 0) <= 0 ||
        !Number.isSafeInteger(result.height) ||
        (result.height ?? 0) <= 0 ||
        typeof result.previewDataUrl !== "string" ||
        !result.previewDataUrl.startsWith("data:image/png;base64,")
    ) {
        throw new Error(
            "Scientific Imagery reader returned an invalid preview."
        );
    }

    if (
        result.metadata?.["Image formation application"] ===
        FORMATION_APPLICATION
    ) {
        try {
            const sidecar = `${filePath}${FORMATION_PREVIEW_SUFFIX}`;

            if ((await stat(sidecar)).size > FORMATION_MAX_PREVIEW_BYTES) {
                throw new Error("Formation previews exceed the size limit.");
            }

            const data = JSON.parse(await readFile(sidecar, "utf8"));

            if (data.version !== 1) {
                throw new Error("Unsupported formation preview version.");
            }

            if (!Array.isArray(data.products) || data.products.length > 12) {
                throw new Error("Invalid formation products.");
            }

            result.formationProducts = data.products;
        } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code !== "ENOENT") {
                result.metadata["Formation previews"] =
                    "Unavailable: the diagnostic preview file could not be read.";
            }
        }
    }

    return { ...result, supportsSourceColorScale: true };
}

/**
 * Read source row or column samples in the requested scaling; positions
 * remain zero-based pixel indices.
 */
export async function readImageSlice(
    filePath: string,
    orientation: SliceOrientation,
    index: number,
    parameters: PluginParameters = {},
    run: Runner = execute,
    scaling?: Scaling
): Promise<SliceData> {
    return (await executeReader(filePath, parameters, run, [
        WORKER_ARGUMENTS.slice,
        orientation,
        String(index),
        ...(scaling ? [scaling] : [])
    ])) as SliceData;
}

/**
 * Read one original source pixel, using the image preview peak as the
 * relative-power reference.
 */
export async function readImagePixel(
    filePath: string,
    row: number,
    column: number,
    parameters: PluginParameters = {},
    run: Runner = execute,
    scaling: Scaling = DEFAULT_SCALING,
    peakPower = 0
): Promise<PixelData> {
    return (await executeReader(filePath, parameters, run, [
        WORKER_ARGUMENTS.pixel,
        String(row),
        String(column),
        scaling,
        String(peakPower)
    ])) as PixelData;
}

/**
 * Compute bounded source-polygon percentiles in the requested scaling and
 * peak reference.
 */
export async function readImageRegion(
    filePath: string,
    polygon: PolygonPoint[],
    parameters: PluginParameters = {},
    run: Runner = execute,
    scaling: Scaling = DEFAULT_SCALING,
    peakPower = 0
): Promise<RegionStatistics> {
    return (await executeReader(filePath, parameters, run, [
        WORKER_ARGUMENTS.region,
        JSON.stringify(polygon),
        scaling,
        String(peakPower)
    ])) as RegionStatistics;
}

/**
 * Ask the Python worker to form a new SICD with the supplied
 * backprojection settings.
 */
export async function formSicd(
    filePath: string,
    outputPath: string,
    settings: FormationSettings,
    parameters: PluginParameters = {},
    run: Runner = execute
): Promise<void> {
    await executeReader(
        filePath,
        parameters,
        run,
        [WORKER_ARGUMENTS.formSicd, outputPath, JSON.stringify(settings)],
        PROCESSING_TIMEOUT_MS
    );
}

/**
 * Ask the Python worker to create a detected SIDD using the supplied
 * display and projection settings.
 */
export async function createSidd(
    filePath: string,
    outputPath: string,
    settings: SiddSettings,
    parameters: PluginParameters = {},
    run: Runner = execute
): Promise<void> {
    await executeReader(
        filePath,
        parameters,
        run,
        [WORKER_ARGUMENTS.createSidd, outputPath, JSON.stringify(settings)],
        PROCESSING_TIMEOUT_MS
    );
}

/**
 * Crop original scientific source pixels into a new file and return its
 * generated path.
 */
export async function cropImage(
    filePath: string,
    directory: string,
    selection: ImageCrop,
    parameters: PluginParameters = {},
    run: Runner = execute
): Promise<string> {
    const result = (await executeReader(
        filePath,
        parameters,
        run,
        [WORKER_ARGUMENTS.crop, directory, JSON.stringify(selection)],
        PROCESSING_TIMEOUT_MS
    )) as { path: string };

    return result.path;
}

export default {
    /** Claim recognized vendor complex/detected TIFFs; leave ordinary TIFFs with Raster. */
    canOpen: async (filePath, parameters) => {
        if (path.basename(filePath).toLowerCase() === "product.xml") {
            return (
                (await executeReader(filePath, parameters, execute, [
                    WORKER_ARGUMENTS.probeRadarsat
                ])) === true
            );
        }
        return (
            ![".tif", ".tiff"].includes(path.extname(filePath).toLowerCase()) ||
            (await executeReader(filePath, parameters, execute, [
                WORKER_ARGUMENTS.probeVendor
            ])) === true
        );
    },
    exportNumerical: async (filePath, outputPath, options, parameters) => {
        await executeReader(
            filePath,
            parameters,
            abortableProcess(
                options.signal ?? new AbortController().signal,
                options.onProgress
            ),
            [
                "--export-numerical",
                outputPath,
                JSON.stringify({
                    scaling: options.scaling ?? DEFAULT_SCALING,
                    compressed: options.compressed !== false,
                    polygon: options.polygon,
                    peakPower: options.peakPower ?? 0,
                    band: options.rasterBand
                })
            ],
            PROCESSING_TIMEOUT_MS
        );
    },
    exportImage: async (
        filePath,
        outputPath,
        parameters,
        scaling,
        colorScale
    ) => {
        await executeReader(
            filePath,
            parameters,
            execute,
            [
                WORKER_ARGUMENTS.export,
                outputPath,
                scaling ?? DEFAULT_SCALING,
                ...(colorScale ? [JSON.stringify(colorScale)] : [])
            ],
            PROCESSING_TIMEOUT_MS
        );
    },
    crop: (filePath, directory, selection, parameters) =>
        cropImage(filePath, directory, selection, parameters),
    createSidd: (filePath, outputPath, settings, parameters) =>
        createSidd(filePath, outputPath, settings, parameters),
    formSicd: (filePath, outputPath, settings, parameters) =>
        formSicd(filePath, outputPath, settings, parameters),
    readRegion: (filePath, polygon, parameters, scaling, peakPower) =>
        readImageRegion(
            filePath,
            polygon,
            parameters,
            execute,
            scaling,
            peakPower
        ),
    readPixel: (filePath, row, column, parameters, scaling, peakPower) =>
        readImagePixel(
            filePath,
            row,
            column,
            parameters,
            execute,
            scaling,
            peakPower
        ),
    readSlice: (filePath, orientation, index, parameters, scaling) =>
        readImageSlice(
            filePath,
            orientation,
            index,
            parameters,
            execute,
            scaling
        ),
    open: (
        filePath,
        parameters,
        scaling?: Scaling,
        colorScale?: ColorScale,
        onProgress?: (percent: number) => void
    ) =>
        openScientificImage(
            filePath,
            parameters,
            execute,
            scaling,
            colorScale,
            onProgress
        )
} satisfies ImagePlugin;

/** Identify a source family without generating a preview or reading image arrays. */
export async function identifyScientificImage(
    filePath: string,
    parameters: PluginParameters = {}
): Promise<string> {
    return (await executeReader(filePath, parameters, execute, [
        "--identify"
    ])) as string;
}
