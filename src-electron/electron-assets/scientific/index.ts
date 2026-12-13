import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type {
    ColorScale,
    ImageCrop,
    PolygonPoint,
    RegionStatistics,
    PixelData,
    Scaling,
    SliceData,
    SliceOrientation,
    ImagePlugin,
    PluginParameters,
    ImagePluginResult
} from "@nova/plugin-sdk";
import { abortableProcess } from "./abortable-process.ts";
import { resolvePythonRuntime } from "./backend/python-runtime.ts";
import type { ExecFileOptionsWithStringEncoding } from "node:child_process";

// Worker resource limits; all timeouts are in milliseconds.
const WORKER_TIMEOUT_MS = 120_000;
const PROCESSING_TIMEOUT_MS = 600_000;
const WORKER_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const WORKER_DIAGNOSTIC_MAX_CHARACTERS = 2000;

/** Worker module resolved relative to the installed Scientific Imagery plugin. */
const WORKER_SCRIPT_PATH = "./backend/reader.py";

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
    export: "--export"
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
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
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
 * Read and validate a scientific preview.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
 * @param scaling - Numerical representation requested for the source samples.
 * @param colorScale - Source-unit clipping limits and ordered RGB palette.
 * @param onProgress - Callback receiving completed work as an integer
 * percentage.
 * @returns And validate a scientific preview.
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

    return { ...result, supportsSourceColorScale: true };
}

/**
 * Read source row or column samples in the requested scaling; positions
 * remain zero-based pixel indices.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param orientation - Horizontal or vertical source slice orientation.
 * @param index - Zero-based source or collection index.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
 * @param scaling - Numerical representation requested for the source samples.
 * @returns Source row or column samples in the requested scaling; positions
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
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param row - Zero-based source row position.
 * @param column - Zero-based source column position.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
 * @param scaling - Numerical representation requested for the source samples.
 * @param peakPower - Peak power used by read image pixel.
 * @returns One original source pixel, using the image preview peak as the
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
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param polygon - Source-pixel edge vertices defining the selected region.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
 * @param scaling - Numerical representation requested for the source samples.
 * @param peakPower - Peak power used by read image region.
 * @returns Computed bounded source-polygon percentiles in the requested
 * scaling and peak reference.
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
 * Crop original scientific source pixels into a new file and return its
 * generated path.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param directory - Local directory containing the relevant source or
 * generated files.
 * @param selection - Selected source bounds, indices, or coordinate
 * identifiers.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param run - Injected process runner used to execute the operation.
 * @returns Crop original scientific source pixels into a new file and return
 * its generated path.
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

/**
 * Read plugin-owned embedded metadata without generating a preview.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @returns Plugin-owned embedded metadata without generating a preview.
 */
export async function readRawMetadata(
    filePath: string,
    parameters: PluginParameters = {}
) {
    return (await executeReader(filePath, parameters, execute, [
        "--metadata"
    ])) as { format: "xml" | "json" | "text"; content: string };
}

export default {
    readMetadata: readRawMetadata,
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

/**
 * Identify a source family without generating a preview or reading image
 * arrays.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @returns Identify a source family without generating a preview or reading
 * image arrays.
 */
export async function identifyScientificImage(
    filePath: string,
    parameters: PluginParameters = {}
): Promise<string> {
    return (await executeReader(filePath, parameters, execute, [
        "--identify"
    ])) as string;
}
