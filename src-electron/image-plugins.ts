import {
    mkdir,
    readdir,
    readFile,
    realpath,
    stat,
    writeFile,
    rename,
    rm
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
    ImagePlugin,
    MetadataAttachment,
    MetadataImageContext,
    NumericalExportOptions,
    ColorScale,
    ImageCrop,
    PolygonPoint,
    RegionStatistics,
    PixelData,
    Scaling,
    SliceData,
    SliceOrientation,
    RibbonActionContext,
    RibbonActionResult,
    PluginParameters,
    ImagePluginManifest
} from "@nova/plugin-sdk";
import { MAX_SOURCE_BANDS } from "../src/constants/image-data";
import {
    validateImageAxes,
    validateAxisOptions,
    axisCoordinate
} from "../src/types/axes";
import { validateColorScale } from "../src/types/color-scale";
import { validateCrop } from "../src/types/crop";
import { validateHistogram } from "../src/types/histogram";
import type {
    ImageInfo as ViewerImageInfo,
    ImagePluginStatus
} from "../src/types/image";
import { isStandardImage, standardImageFormat } from "../src/types/image-edit";
import {
    settingsFields,
    settingsDefaults,
    validatePluginSettings,
    validateSettingValue,
    validateSettingsValues
} from "../src/types/plugin-settings";
import { validateProcessingChain } from "../src/types/processing-chain";
import { validatePolygon } from "../src/types/region";
import { validateRibbon } from "../src/types/ribbon.ts";
import { isScaling } from "../src/types/scaling";
import { videoFormat } from "./electron-assets/video-formats";
import { PluginPythonService } from "./plugin-python";
import { readPluginUI } from "./plugin-ui";
import type { ProcessingChains } from "./processing-chains";
import { videoFiles } from "./video-stream";
import type { Dirent } from "node:fs";

/** Bounds on untrusted plugin results, independent of source band count. */
const MAX_SLICE_SAMPLE_COUNT = 4096;
const MAX_IMAGE_SUMMARY_FIELDS = 200;
const MAX_IMAGE_SUMMARY_KEY_LENGTH = 200;
const MAX_IMAGE_SUMMARY_VALUE_LENGTH = 10000;
const MAX_PREVIEW_DATA_URL_LENGTH = 32 * 1024 * 1024;

type ImageInfo = ViewerImageInfo;

/** A validated manifest paired with its loaded decoder implementation. */
type LoadedPlugin = {
    directory?: string;
    manifest: ImagePluginManifest;

    implementation: ImagePlugin;

    baseParameters: PluginParameters;
};

/**
 * Retain a per-request band without mutating shared plugin configuration.
 *
 * @param parameters - Plugin parameters controlling source interpretation and
 * execution.
 * @param band - One-based source band or measurement selection.
 * @returns Retained a per-request band without mutating shared plugin
 * configuration.
 */
function rasterParameters(
    parameters: PluginParameters = {},
    band?: number
): PluginParameters {
    if (band === undefined) {
        return parameters;
    }
    if (!Number.isSafeInteger(band) || band < 1 || band > MAX_SOURCE_BANDS) {
        throw new Error(
            `GeoTIFF band must be an integer from 1 to ${MAX_SOURCE_BANDS}.`
        );
    }
    return { ...parameters, rasterBand: band };
}

/**
 * Discover decoders and validate their outputs at the renderer/plugin
 * boundary.
 */
export class ImagePlugins {
    /**
     * Export supported scientific and standard rasters through the configured
     * Python worker.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param outputPath - Host-selected destination path; the source remains
     * separate.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param colorScale - Source-unit clipping limits and ordered RGB palette.
     * @param band - One-based source band or measurement selection.
     */
    async exportRaster(
        filePath: string,
        outputPath: string,
        scaling?: Scaling,
        colorScale?: ColorScale,
        band?: number
    ): Promise<void> {
        const preferred =
            this.plugins.find(
                item =>
                    this.openedImages.has(
                        JSON.stringify([filePath, item.manifest.id])
                    ) && typeof item.implementation.exportImage === "function"
            )?.manifest.id ??
            this.plugins.find(
                item =>
                    item.manifest.extensions.includes(
                        path.extname(filePath).slice(1).toLowerCase()
                    ) && typeof item.implementation.exportImage === "function"
            )?.manifest.id ??
            "nova.raster";
        const plugin =
            this.plugins.find(
                item =>
                    item.manifest.id === preferred &&
                    typeof item.implementation.exportImage === "function"
            ) ??
            this.plugins.find(
                item => typeof item.implementation.exportImage === "function"
            );

        if (!plugin?.implementation.exportImage) {
            throw new Error(
                "This export format requires a raster export plugin and its configured Python environment."
            );
        }

        if (scaling !== undefined && !isScaling(scaling)) {
            throw new Error("Invalid export scaling.");
        }

        await plugin.implementation.exportImage(
            filePath,
            outputPath,
            rasterParameters(plugin.manifest.parameters, band),
            scaling,
            colorScale ? validateColorScale(colorScale) : undefined
        );
    }

    private readonly openedImages = new Map<
        string,
        {
            productType?: string;

            sourcePath?: string;

            width: number | undefined;

            height: number | undefined;

            scalingOptions?: Scaling[];

            peakPower?: number;

            supportsSourcePixels?: boolean;

            supportsSourceSlices?: boolean;

            supportsSourceRegions?: boolean;

            supportsNumericalExport?: boolean;

            supportsSourceColorScale?: boolean;

            rasterBandCount?: number;

            supportsCrop?: boolean;

            supportsNativeSave?: boolean;
        }
    >();
    private settingsOverrides: Record<string, Record<string, unknown>> = {};
    private settingsSaves: Promise<unknown> = Promise.resolve();
    private readonly settingsFile: string;

    private plugins: LoadedPlugin[] = [];
    private errors: string[] = [];

    private readonly directory: string;

    private readonly processingChains: ProcessingChains | undefined;

    private readonly pythonService: PluginPythonService;

    private readonly bundledDirectory: string | undefined;

    private readonly developmentDirectory: string | undefined;

    /**
     * Configure user and optional bundled plugin directories; discovery
     * begins with reload.
     */
    constructor(
        directory: string,
        bundledDirectory?: string,
        developmentDirectory?: string,
        processingChains?: ProcessingChains,
        settingsFile?: string
    ) {
        this.directory = directory;
        this.settingsFile =
            settingsFile ?? path.join(directory, ".settings.json");
        this.processingChains = processingChains;
        this.developmentDirectory = developmentDirectory;
        this.pythonService = new PluginPythonService(
            path.join(path.dirname(directory), "python-environments")
        );
        this.bundledDirectory = bundledDirectory;
    }

    /**
     * Return installed plugin manifests together with discovery errors.
     *
     * @returns Installed plugin manifests and readable discovery errors.
     */
    get status(): ImagePluginStatus {
        return {
            directory: this.directory,
            plugins: this.plugins.map(({ manifest }) => ({
                ...manifest,
                extensions: [...manifest.extensions],
                ...(manifest.filenames && {
                    filenames: [...manifest.filenames]
                }),
                ...(manifest.filenamePrefixes && {
                    filenamePrefixes: [...manifest.filenamePrefixes]
                })
            })),
            errors: [...this.errors]
        };
    }

    /**
     * Probe installed native readers before offering the generic data
     * importer.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns Reader identity after probing installed native readers before
     * offering the generic data importer.
     */
    async hasSpecializedReader(filePath: string): Promise<boolean> {
        for (const { manifest, implementation } of this.plugins) {
            if (
                manifest.id === "nova.raster" ||
                !implementation.canOpen ||
                !manifest.extensions.includes(
                    path.extname(filePath).slice(1).toLowerCase()
                )
            ) {
                continue;
            }
            try {
                if (
                    await implementation.canOpen(
                        filePath,
                        manifest.parameters ?? {}
                    )
                ) {
                    return true;
                }
            } catch {
                /* A native reader rejecting a source does not prevent generic import. */
            }
        }
        return false;
    }

    /**
     * Run Raster's inspector without blocking its outstanding import question.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param configuration - Selected source interpretation or plugin action
     * configuration.
     * @param signal - Optional cancellation signal for pending asynchronous
     * work.
     * @returns Source header inspection or a bounded data-import preview.
     */
    async inspectData(
        filePath: string,
        configuration?: unknown,
        signal?: AbortSignal
    ): Promise<unknown> {
        const manifest = this.plugins.find(
            item => item.manifest.id === "nova.raster"
        )?.manifest;
        if (!manifest || !this.bundledDirectory) {
            throw new Error(
                "The built-in Raster data importer is unavailable."
            );
        }
        const directory = path.join(this.bundledDirectory, "raster");
        const runtime = this.pythonService.forPlugin(
            manifest.id,
            directory,
            manifest.parameters ?? {}
        );
        try {
            const result = await runtime.run(
                "backend/data_import_worker.py",
                [
                    path.resolve(
                        this.bundledDirectory,
                        "../scientific/backend"
                    ),
                    filePath,
                    JSON.stringify(configuration ?? null)
                ],
                {
                    timeout: 120000,
                    maxBuffer: 8 * 1024 * 1024,
                    ...(signal && { signal })
                }
            );
            return JSON.parse(result.stdout);
        } catch (cause) {
            if (signal?.aborted) {
                throw new Error("Data import cancelled.");
            }
            const diagnostic = (cause as { stderr?: string }).stderr
                ?.trim()
                .split(/\r?\n/)
                .filter(Boolean)
                .at(-1);

            throw new Error(
                diagnostic?.slice(0, 2000) ||
                    (cause instanceof Error
                        ? cause.message
                        : "Unable to inspect the source data.")
            );
        }
    }

    /**
     * Resolve plugin-owned companion files within one import batch.
     *
     * @param files - Absolute selected or extracted paths.
     * @returns Companion paths retained on disk but not opened separately.
     */
    async importCompanions(files: string[]): Promise<Set<string>> {
        const selected = new Set(files);
        const companions = new Set<string>();
        for (const file of files) {
            for (const { manifest, implementation } of this.plugins) {
                if (
                    !implementation.referencedFiles ||
                    !manifest.extensions.includes(
                        path.extname(file).slice(1).toLowerCase()
                    )
                ) {
                    continue;
                }
                const references = await implementation.referencedFiles(
                    file,
                    manifest.parameters ?? {}
                );
                if (
                    !Array.isArray(references) ||
                    references.length > 10000 ||
                    references.some(
                        value =>
                            typeof value !== "string" || !path.isAbsolute(value)
                    )
                ) {
                    throw new Error("Invalid plugin companion paths.");
                }
                for (const reference of references) {
                    const resolved = path.resolve(reference);
                    if (resolved !== file && selected.has(resolved)) {
                        companions.add(resolved);
                    }
                }
            }
        }
        return companions;
    }

    /**
     * Resolve the original file represented by an opened source descriptor.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @returns Resolved the original file represented by an opened source
     * descriptor.
     */
    originalSourcePath(filePath: string, pluginId?: string): string {
        return (
            this.openedImages.get(JSON.stringify([filePath, pluginId]))
                ?.sourcePath ?? filePath
        );
    }

    /**
     * Read the source reader's native-copy capability from host-owned state.
     *
     * @param filePath - Previously opened source path.
     * @param pluginId - Owning source decoder, when supplied.
     * @returns Whether Save may copy a standalone native source file.
     */
    canSaveNative(filePath: string, pluginId?: string): boolean {
        return (
            this.openedImages.get(JSON.stringify([filePath, pluginId]))
                ?.supportsNativeSave !== false
        );
    }

    /**
     * Discover and validate plugins, allowing user installations to
     * override matching bundled identifiers.
     *
     * @returns Discover and validate plugins, allowing user installations to
     * override matching bundled identifiers.
     */
    async reload(): Promise<ImagePluginStatus> {
        await mkdir(this.directory, { recursive: true });

        const plugins: LoadedPlugin[] = [];
        const errors: string[] = [];
        try {
            const stored = JSON.parse(
                await readFile(this.settingsFile, "utf8")
            );
            if (
                stored?.version !== 1 ||
                !stored.plugins ||
                typeof stored.plugins !== "object" ||
                Array.isArray(stored.plugins)
            ) {
                throw new Error("Invalid plugin settings file.");
            }
            this.settingsOverrides = stored.plugins;
        } catch (cause) {
            this.settingsOverrides = {};
            if ((cause as NodeJS.ErrnoException).code !== "ENOENT") {
                errors.push(
                    `Plugin settings: ${cause instanceof Error ? cause.message : String(cause)}`
                );
            }
        }
        const entries: {
            entry: Pick<Dirent, "name" | "isDirectory" | "isSymbolicLink">;
            directory: string;
            bundled: boolean;
        }[] = (await readdir(this.directory, { withFileTypes: true }))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(entry => ({
                entry,
                directory: this.directory,
                bundled: false
            }));

        if (this.bundledDirectory) {
            entries.push(
                ...(
                    await readdir(this.bundledDirectory, {
                        withFileTypes: true
                    })
                )
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map(entry => ({
                        entry,
                        directory: this.bundledDirectory!,
                        bundled: true
                    }))
            );
        }

        if (this.developmentDirectory) {
            entries.unshift({
                entry: {
                    name: path.basename(this.developmentDirectory),
                    isDirectory: () => true,
                    isSymbolicLink: () => false
                },
                directory: path.dirname(this.developmentDirectory),
                bundled: false
            });
        }

        for (const { entry, directory, bundled } of entries) {
            if (!entry.isDirectory() && !entry.isSymbolicLink()) {
                continue;
            }

            try {
                const folder = await realpath(path.join(directory, entry.name));
                if (!(await stat(folder)).isDirectory()) {
                    continue;
                }
                const manifest = JSON.parse(
                    await readFile(path.join(folder, "plugin.json"), "utf8")
                ) as ImagePluginManifest;

                if (
                    (manifest.imageTab !== undefined &&
                        (typeof manifest.imageTab !== "string" ||
                            !manifest.imageTab.trim() ||
                            manifest.imageTab.length > 100)) ||
                    manifest.apiVersion !== 1 ||
                    typeof manifest.id !== "string" ||
                    !/^[a-z0-9][a-z0-9.-]*$/.test(manifest.id) ||
                    typeof manifest.name !== "string" ||
                    !manifest.name.trim() ||
                    typeof manifest.main !== "string" ||
                    (manifest.filenamePrefixes !== undefined &&
                        (!Array.isArray(manifest.filenamePrefixes) ||
                            manifest.filenamePrefixes.length > 32 ||
                            !manifest.filenamePrefixes.every(
                                prefix =>
                                    typeof prefix === "string" &&
                                    /^[a-z0-9_-]{2,64}$/i.test(prefix)
                            ))) ||
                    (manifest.filenames !== undefined &&
                        (!Array.isArray(manifest.filenames) ||
                            manifest.filenames.length > 32 ||
                            !manifest.filenames.every(
                                name =>
                                    typeof name === "string" &&
                                    /^[a-z0-9][a-z0-9_.-]{1,127}$/i.test(
                                        name
                                    ) &&
                                    !name.includes("..")
                            ))) ||
                    !Array.isArray(manifest.extensions) ||
                    !manifest.extensions.every(
                        extension =>
                            typeof extension === "string" &&
                            /^[a-z0-9]+$/.test(extension)
                    )
                ) {
                    throw new Error(
                        "Invalid image plugin manifest or unsupported API version."
                    );
                }

                if (
                    manifest.parameters !== undefined &&
                    (!manifest.parameters ||
                        typeof manifest.parameters !== "object" ||
                        Array.isArray(manifest.parameters) ||
                        !Object.values(manifest.parameters).every(
                            value =>
                                value === null ||
                                typeof value === "string" ||
                                typeof value === "boolean" ||
                                (typeof value === "number" &&
                                    Number.isFinite(value))
                        ))
                ) {
                    throw new Error(
                        "Plugin parameters must be an object of strings, finite numbers, booleans, or null."
                    );
                }

                if (manifest.settings !== undefined) {
                    validatePluginSettings(manifest.settings);
                }
                const baseParameters = {
                    ...manifest.parameters,
                    ...settingsDefaults(manifest.settings)
                };
                const overrides: Record<string, unknown> = {};
                const stored = this.settingsOverrides[manifest.id];
                for (const field of settingsFields(manifest.settings)) {
                    if (!stored || !Object.hasOwn(stored, field.key)) {
                        continue;
                    }
                    try {
                        overrides[field.key] = validateSettingValue(
                            field,
                            stored[field.key]
                        );
                    } catch {
                        errors.push(
                            `${manifest.name}: ignored invalid saved setting ${field.label}.`
                        );
                    }
                }
                manifest.parameters = Object.freeze({
                    ...baseParameters,
                    ...overrides
                }) as PluginParameters;

                if (manifest.ribbon !== undefined) {
                    validateRibbon(manifest.ribbon);
                }

                if (
                    !manifest.extensions.length &&
                    !manifest.filenamePrefixes?.length &&
                    !manifest.filenames?.length &&
                    !manifest.ribbon?.tabs.length &&
                    !manifest.settings?.tabs.length
                ) {
                    throw new Error(
                        "Plugin must provide image types or ribbon tabs or settings tabs."
                    );
                }

                if (
                    plugins.some(plugin => plugin.manifest.id === manifest.id)
                ) {
                    if (bundled) {
                        continue;
                    }

                    throw new Error("Duplicate plugin ID.");
                }

                const modulePath = await realpath(
                    path.resolve(folder, manifest.main)
                );
                const relative = path.relative(folder, modulePath);

                if (
                    relative.startsWith("..") ||
                    path.isAbsolute(relative) ||
                    ![".ts", ".mjs", ".js"].includes(path.extname(modulePath))
                ) {
                    throw new Error(
                        "Plugin main must be a .ts, .mjs, or .js file inside its folder."
                    );
                }

                // External user-installed modules must stay outside the application bundle.
                // Node caches modules; restart Nova Imagery after changing an already loaded module.
                const module = (await import(
                    /* @vite-ignore */ pathToFileURL(modulePath).href
                )) as { default?: ImagePlugin };

                if (
                    !module.default ||
                    ((manifest.extensions.length > 0 ||
                        !!manifest.filenamePrefixes?.length ||
                        !!manifest.filenames?.length) &&
                        typeof module.default.open !== "function") ||
                    (manifest.ribbon?.tabs.some(tab =>
                        tab.groups.some(group => group.buttons.length > 0)
                    ) &&
                        typeof module.default.executeRibbonAction !==
                            "function") ||
                    (module.default.interpretMetadataAxes !== undefined &&
                        typeof module.default.interpretMetadataAxes !==
                            "function") ||
                    (module.default.crop !== undefined &&
                        typeof module.default.crop !== "function") ||
                    (module.default.exportNumerical !== undefined &&
                        typeof module.default.exportNumerical !== "function") ||
                    (module.default.readRegion !== undefined &&
                        typeof module.default.readRegion !== "function") ||
                    (module.default.readMetadata !== undefined &&
                        typeof module.default.readMetadata !== "function") ||
                    (module.default.readPixel !== undefined &&
                        typeof module.default.readPixel !== "function") ||
                    (module.default.readSlice !== undefined &&
                        typeof module.default.readSlice !== "function") ||
                    (module.default.initialize !== undefined &&
                        typeof module.default.initialize !== "function") ||
                    (module.default.referencedFiles !== undefined &&
                        typeof module.default.referencedFiles !== "function") ||
                    (module.default.canOpen !== undefined &&
                        typeof module.default.canOpen !== "function")
                ) {
                    throw new Error(
                        "Plugin must export handlers for its image types and ribbon buttons."
                    );
                }

                await module.default.initialize?.({
                    scientific: {
                        backendDirectory: this.bundledDirectory
                            ? path.resolve(
                                  this.bundledDirectory,
                                  "../scientific/backend"
                              )
                            : fileURLToPath(
                                  new URL(
                                      "./electron-assets/scientific/backend",
                                      import.meta.url
                                  )
                              ),
                        module: this.bundledDirectory
                            ? pathToFileURL(
                                  path.resolve(
                                      this.bundledDirectory,
                                      "../scientific/family.ts"
                                  )
                              ).href
                            : new URL(
                                  "./electron-assets/scientific/family.ts",
                                  import.meta.url
                              ).href
                    },
                    pluginId: manifest.id,
                    dataDirectory: path.join(
                        path.dirname(this.directory),
                        "plugin-data",
                        manifest.id
                    ),
                    directory: folder,
                    python: this.pythonService.forPlugin(
                        manifest.id,
                        folder,
                        manifest.parameters ?? {}
                    )
                });
                plugins.push({
                    directory: folder,
                    manifest,
                    implementation: module.default,
                    baseParameters
                });
            } catch (cause) {
                errors.push(
                    `${entry.name}: ${cause instanceof Error ? cause.message : String(cause)}`
                );
            }
        }

        this.plugins = plugins;
        this.errors = errors;

        return this.status;
    }

    /**
     * Validate the full submitted draft and publish it only after an atomic
     * write.
     *
     * @param value - Untrusted or current value to validate or transform.
     * @returns Validated the full submitted draft and publish it only after an
     * atomic write.
     */
    saveSettings(value: unknown): Promise<ImagePluginStatus> {
        const save = this.settingsSaves
            .catch(() => {})
            .then(async () => {
                if (
                    !value ||
                    typeof value !== "object" ||
                    Array.isArray(value)
                ) {
                    throw new Error("Invalid plugin settings draft.");
                }
                const updates = Object.entries(value).map(([id, values]) => {
                    const plugin = this.plugins.find(
                        item => item.manifest.id === id
                    );
                    if (!plugin?.manifest.settings) {
                        throw new Error("Unknown plugin settings.");
                    }
                    return {
                        plugin,
                        values: validateSettingsValues(
                            plugin.manifest.settings,
                            values
                        )
                    };
                });
                const stored = { ...this.settingsOverrides };
                for (const { plugin, values } of updates) {
                    const defaults = settingsDefaults(plugin.manifest.settings);
                    stored[plugin.manifest.id] = Object.fromEntries(
                        Object.entries(values).filter(
                            ([key, value]) => value !== defaults[key]
                        )
                    );
                }
                await mkdir(path.dirname(this.settingsFile), {
                    recursive: true
                });
                const temporary = `${this.settingsFile}.tmp`;
                try {
                    await writeFile(
                        temporary,
                        JSON.stringify(
                            { version: 1, plugins: stored },
                            null,
                            2
                        ),
                        { mode: 0o600 }
                    );
                    await rename(temporary, this.settingsFile);
                } finally {
                    await rm(temporary, { force: true });
                }
                this.settingsOverrides = stored;
                for (const { plugin, values } of updates) {
                    plugin.manifest.parameters = Object.freeze({
                        ...plugin.baseParameters,
                        ...values
                    });
                }
                return this.status;
            });
        this.settingsSaves = save;
        return save;
    }

    /**
     * Restrict native browsing to an installed plugin's declared path fields.
     *
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param key - Property, dataset, or settings key to resolve.
     * @returns The declared file/directory kind, or undefined for a non-path
     * setting.
     */
    settingsPathKind(pluginId: string, key: string): "file" | "directory" {
        const field = settingsFields(
            this.plugins.find(item => item.manifest.id === pluginId)?.manifest
                .settings
        ).find(field => field.key === key);
        if (!field || (field.type !== "file" && field.type !== "directory")) {
            throw new Error("Unknown plugin path setting.");
        }
        return field.type;
    }

    /**
     * Build native file-picker filters from the extensions accepted by
     * installed decoders.
     *
     * @returns Native file-picker filters built from installed reader claims.
     */
    get filters(): {
        name: string;

        extensions: string[];
    }[] {
        if (
            !this.plugins.some(
                plugin =>
                    plugin.manifest.extensions.length ||
                    plugin.manifest.filenamePrefixes?.length ||
                    plugin.manifest.filenames?.length
            )
        ) {
            return [];
        }

        return [
            {
                name: "Supported images",
                extensions: this.plugins.some(
                    plugin =>
                        plugin.manifest.filenamePrefixes?.length ||
                        plugin.manifest.filenames?.length
                )
                    ? ["*"]
                    : [
                          ...new Set(
                              this.plugins.flatMap(
                                  plugin => plugin.manifest.extensions
                              )
                          )
                      ]
            },
            ...this.plugins
                .filter(
                    plugin =>
                        plugin.manifest.extensions.length ||
                        plugin.manifest.filenamePrefixes?.length ||
                        plugin.manifest.filenames?.length
                )
                .map(({ manifest }) => {
                    return {
                        name: manifest.name,
                        extensions:
                            manifest.filenamePrefixes?.length ||
                            manifest.filenames?.length
                                ? ["*"]
                                : manifest.extensions
                    };
                })
        ];
    }

    /**
     * Load a compiled UI only from the registered invoking plugin.
     *
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param entry - Entry used by read ui.
     * @returns Loaded a compiled UI only from the registered invoking plugin.
     */
    async readUI(pluginId: string, entry: string): Promise<string> {
        const plugin = this.plugins.find(
            plugin => plugin.manifest.id === pluginId
        );
        if (!plugin?.directory) {
            throw new Error("Unknown plugin UI owner.");
        }
        return readPluginUI(plugin.directory, entry);
    }

    /**
     * Validate the action and source before invoking the owning plugin.
     *
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param actionId - Identifier of the plugin action to invoke.
     * @param context - Host services and workspace callbacks required by this
     * operation.
     * @returns Validated the action and source before invoking the owning
     * plugin.
     */
    async executeRibbonAction(
        pluginId: string,
        actionId: string,
        context: RibbonActionContext
    ): Promise<RibbonActionResult> {
        const plugin = this.plugins.find(
            plugin => plugin.manifest.id === pluginId
        );
        const button = plugin?.manifest.ribbon?.tabs
            .flatMap(tab => tab.groups.flatMap(group => group.buttons))
            .find(button => button.id === actionId);

        if (!plugin || !button || !plugin.implementation.executeRibbonAction) {
            throw new Error("Unknown plugin ribbon action.");
        }

        if (button.requiresWorkspace && !context.workspacePath) {
            throw new Error("Open a workspace before using this action.");
        }

        let activeImage = null;
        const requested = context.activeImage;
        if (requested != null) {
            if (
                typeof requested !== "object" ||
                typeof requested.path !== "string" ||
                typeof requested.pluginId !== "string"
            ) {
                throw new Error("Invalid active product.");
            }
            const opened = this.openedImages.get(
                JSON.stringify([requested.path, requested.pluginId])
            );
            if (!opened) {
                throw new Error(
                    "The active product must be opened in Nova Imagery."
                );
            }
            const band = requested.band ?? 1;
            if (
                !Number.isSafeInteger(band) ||
                band < 1 ||
                band > (opened.rasterBandCount ?? 1)
            ) {
                throw new Error("Invalid active product selection.");
            }
            activeImage = {
                path: requested.path,
                pluginId: requested.pluginId,
                band,
                ...(opened.productType && { productType: opened.productType })
            };
        }
        if (
            button.sourcePlugins &&
            (!activeImage ||
                !button.sourcePlugins.includes(activeImage.pluginId))
        ) {
            throw new Error(
                "Select a compatible image window before using this action."
            );
        }

        if (
            button.sourceProductTypes &&
            (!activeImage?.productType ||
                !button.sourceProductTypes.includes(activeImage.productType))
        ) {
            throw new Error(
                "Select a compatible product type before using this action."
            );
        }
        let processingChain;

        if (activeImage) {
            processingChain = await this.processingChains?.read(
                activeImage.path
            );
        } else {
            processingChain = undefined;
        }
        if (button.requiresProcessingChain && !processingChain) {
            throw new Error(
                "Select a product with recorded processing history."
            );
        }
        const result = await plugin.implementation.executeRibbonAction(
            actionId,
            {
                workspacePath: context.workspacePath,
                activeImage,
                ...(processingChain && { processingChain }),
                ...(context.files && { files: context.files }),
                ...(context.products && { products: context.products }),
                ...(context.dialogs && { dialogs: context.dialogs }),
                ...(context.operation && { operation: context.operation })
            },
            plugin.manifest.parameters ?? Object.freeze({})
        );

        if (result === undefined) {
            return {};
        }

        if (
            !result ||
            typeof result !== "object" ||
            (result.cancelled !== undefined &&
                typeof result.cancelled !== "boolean") ||
            (result.message !== undefined &&
                typeof result.message !== "string") ||
            (result.outputFiles !== undefined &&
                (!Array.isArray(result.outputFiles) ||
                    result.outputFiles.length > 20 ||
                    result.outputFiles.some(
                        file =>
                            typeof file !== "string" || !path.isAbsolute(file)
                    )))
        ) {
            throw new Error("Invalid plugin action result.");
        }

        return {
            ...(!(result.processingChain === undefined) && {
                processingChain: validateProcessingChain(result.processingChain)
            }),
            ...(!(result.cancelled === undefined) && {
                cancelled: result.cancelled
            }),
            ...(!(result.message === undefined) && { message: result.message }),
            ...(!(result.outputFiles === undefined) && {
                outputFiles: [...result.outputFiles]
            })
        };
    }

    /**
     * Validate an opened image and polygon, then validate finite source
     * statistics returned by its plugin.
     */
    /**
     * Require an opened source and validate scaling, band and polygon before
     * numerical export.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param outputPath - Host-selected destination path; the source remains
     * separate.
     * @param options - Operation settings, including any optional limits and
     * callbacks.
     * @param signal - Optional cancellation signal for pending asynchronous
     * work.
     * @param onProgress - Callback receiving completed work as an integer
     * percentage.
     */
    async exportNumerical(
        filePath: string,
        outputPath: string,
        options: NumericalExportOptions,
        signal?: AbortSignal,
        onProgress?: (percent: number) => void
    ): Promise<void> {
        const image = this.openedImages.get(
            JSON.stringify(
                options.rasterBand === undefined
                    ? [filePath, options.pluginId]
                    : [filePath, options.pluginId, options.rasterBand]
            )
        );
        const plugin = this.plugins.find(
            item => item.manifest.id === options.pluginId
        );
        if (
            !image?.supportsNumericalExport ||
            !image.width ||
            !image.height ||
            !plugin?.implementation.exportNumerical
        ) {
            throw new Error("This reader does not support numerical export.");
        }
        if (
            options.scaling !== undefined &&
            (!isScaling(options.scaling) ||
                (image.scalingOptions &&
                    !image.scalingOptions.includes(options.scaling)))
        ) {
            throw new Error("Scaling is unavailable for this image.");
        }
        if (
            ![".npz", ".csv"].includes(path.extname(outputPath).toLowerCase())
        ) {
            throw new Error("Choose .npz or .csv for numerical export.");
        }

        let polygon;

        if (options.polygon) {
            polygon = validatePolygon(
                options.polygon,
                image.width,
                image.height
            );
        } else {
            polygon = undefined;
        }
        await plugin.implementation.exportNumerical(
            filePath,
            outputPath,
            {
                scaling: options.scaling,
                compressed: options.compressed !== false,
                polygon,
                rasterBand: options.rasterBand,
                signal,
                onProgress,
                peakPower: image.peakPower ?? 0
            },
            rasterParameters(plugin.manifest.parameters, options.rasterBand)
        );
    }

    async readRegion(
        filePath: string,
        pluginId: string,
        polygon: PolygonPoint[],
        scaling?: Scaling,
        band?: number
    ): Promise<RegionStatistics> {
        const image = this.openedImages.get(
            JSON.stringify(
                band === undefined
                    ? [filePath, pluginId]
                    : [filePath, pluginId, band]
            )
        );
        const plugin = this.plugins.find(item => item.manifest.id === pluginId);

        if (
            !image?.width ||
            !image.height ||
            !plugin?.implementation.readRegion ||
            !image.supportsSourceRegions
        ) {
            throw new Error("Open an image with source region support first.");
        }

        const points = validatePolygon(polygon, image.width, image.height);

        if (
            scaling !== undefined &&
            (!isScaling(scaling) || !image.scalingOptions?.includes(scaling))
        ) {
            throw new Error("Scaling is unavailable for this image.");
        }

        const result = await plugin.implementation.readRegion(
            filePath,
            points,
            rasterParameters(plugin.manifest.parameters, band),
            scaling,
            image.peakPower
        );

        /**
         * Require a bounded, nonempty collection of finite or null numeric
         * statistics.
         *
         * @param statistics - Source statistics indexed by their
         * human-readable labels.
         * @returns Require a bounded, nonempty collection of finite or null
         * numeric statistics.
         */
        const validStatistics = (statistics: unknown) =>
            statistics &&
            typeof statistics === "object" &&
            !Array.isArray(statistics) &&
            Object.keys(statistics).length > 0 &&
            Object.keys(statistics).length <= 200 &&
            Object.entries(statistics).every(
                ([key, value]) =>
                    key.length <= 100 &&
                    (value === null ||
                        (typeof value === "number" && Number.isFinite(value)))
            );

        if (
            !result ||
            !validStatistics(result.statistics) ||
            typeof result.valueLabel !== "string" ||
            !result.valueLabel.length ||
            result.valueLabel.length > 100 ||
            !Number.isSafeInteger(result.sampleCount) ||
            result.sampleCount < 0 ||
            result.sampleCount > 2560000 ||
            typeof result.sampled !== "boolean" ||
            (result.wholeImageStatistics !== undefined &&
                !validStatistics(result.wholeImageStatistics))
        ) {
            throw new Error("Plugin returned invalid region statistics.");
        }

        if (result.histogram !== undefined) {
            return {
                ...result,
                histogram: validateHistogram(
                    result.histogram,
                    result.sampleCount
                )
            };
        }

        return result;
    }

    /**
     * Read embedded metadata only for an opened source, with bounded display
     * output.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns Embedded metadata only for an opened source, with bounded
     * display output.
     */
    async rawMetadata(filePath: string, pluginId: string, band?: number) {
        const image = this.openedImages.get(
            JSON.stringify([filePath, pluginId])
        );
        const plugin = this.plugins.find(item => item.manifest.id === pluginId);
        if (!image || !plugin?.implementation.readMetadata) {
            throw new Error("Raw metadata is unavailable for this reader.");
        }
        const result = await plugin.implementation.readMetadata(
            filePath,
            rasterParameters(plugin.manifest.parameters, band)
        );
        if (
            !result ||
            !["xml", "json", "text"].includes(result.format) ||
            typeof result.content !== "string" ||
            Buffer.byteLength(result.content) > 16 * 1024 * 1024
        ) {
            throw new Error(
                "Reader returned invalid metadata or metadata exceeds the 16 MB display limit."
            );
        }
        return result;
    }

    /**
     * Validate source pixel bounds and scaling before reading from the owning
     * plugin.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param row - Zero-based source row position.
     * @param column - Zero-based source column position.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     * @returns Validated source pixel bounds and scaling before reading from
     * the owning plugin.
     */
    async readPixel(
        filePath: string,
        pluginId: string,
        row: number,
        column: number,
        scaling?: Scaling,
        band?: number
    ): Promise<PixelData> {
        const image = this.openedImages.get(
            JSON.stringify(
                band === undefined
                    ? [filePath, pluginId]
                    : [filePath, pluginId, band]
            )
        );
        const plugin = this.plugins.find(item => item.manifest.id === pluginId);

        if (
            !image ||
            !plugin?.implementation.readPixel ||
            !image.supportsSourcePixels
        ) {
            throw new Error("Open an image with source pixel support first.");
        }

        if (
            !Number.isSafeInteger(row) ||
            !Number.isSafeInteger(column) ||
            row < 0 ||
            column < 0 ||
            row >= (image.height ?? 0) ||
            column >= (image.width ?? 0)
        ) {
            throw new Error("Pixel is outside the image.");
        }

        if (
            scaling !== undefined &&
            (!isScaling(scaling) || !image.scalingOptions?.includes(scaling))
        ) {
            throw new Error("Scaling is unavailable for this image.");
        }

        const result = await plugin.implementation.readPixel(
            filePath,
            row,
            column,
            rasterParameters(plugin.manifest.parameters, band),
            scaling,
            image.peakPower
        );

        if (
            !result ||
            typeof result.valueLabel !== "string" ||
            !result.valueLabel.length ||
            result.valueLabel.length > 100 ||
            !(
                result.value === null ||
                (typeof result.value === "number" &&
                    Number.isFinite(result.value))
            )
        ) {
            throw new Error("Plugin returned invalid pixel data.");
        }

        if (result.coordinates !== undefined) {
            if (
                !Array.isArray(result.coordinates) ||
                result.coordinates.length > 16
            ) {
                throw new Error("Plugin returned invalid pixel coordinates.");
            }
            for (const coordinate of result.coordinates) {
                if (
                    coordinate?.dimension !== undefined &&
                    !["row", "column"].includes(coordinate.dimension)
                ) {
                    throw new Error("Invalid pixel coordinate dimension.");
                }
                if (
                    coordinate?.axisId !== undefined &&
                    !/^[a-z][a-z0-9-]{0,60}$/.test(coordinate.axisId)
                ) {
                    throw new Error("Invalid pixel coordinate identifier.");
                }
                const axis = {
                    ...coordinate,
                    origin: coordinate?.value,
                    spacing: 1
                };
                validateImageAxes({ row: axis, column: axis });
            }
        }
        return {
            value: result.value,
            valueLabel: result.valueLabel,
            ...(result.coordinates && { coordinates: result.coordinates })
        };
    }

    /**
     * Validate a source slice request and the ordered sample positions
     * returned by the plugin.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param orientation - Horizontal or vertical source slice orientation.
     * @param index - Zero-based source or collection index.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     * @returns Validated a source slice request and the ordered sample
     * positions returned by the plugin.
     */
    async readSlice(
        filePath: string,
        pluginId: string,
        orientation: SliceOrientation,
        index: number,
        scaling?: Scaling,
        band?: number
    ): Promise<SliceData> {
        const image = this.openedImages.get(
            JSON.stringify(
                band === undefined
                    ? [filePath, pluginId]
                    : [filePath, pluginId, band]
            )
        );
        const plugin = this.plugins.find(item => item.manifest.id === pluginId);

        if (
            !image ||
            !plugin?.implementation.readSlice ||
            !image.supportsSourceSlices
        ) {
            throw new Error("Open an image with source slice support first.");
        }

        const limit = orientation === "horizontal" ? image.height : image.width;

        if (
            !["horizontal", "vertical"].includes(orientation) ||
            !Number.isSafeInteger(index) ||
            index < 0 ||
            limit === undefined ||
            index >= limit
        ) {
            throw new Error("Slice index is outside the image.");
        }

        if (
            scaling !== undefined &&
            (!isScaling(scaling) || !image.scalingOptions?.includes(scaling))
        ) {
            throw new Error("Scaling is unavailable for this image.");
        }

        const result = await plugin.implementation.readSlice(
            filePath,
            orientation,
            index,
            rasterParameters(plugin.manifest.parameters, band),
            scaling
        );
        const length =
            orientation === "horizontal" ? image.width : image.height;

        if (
            !result ||
            !Array.isArray(result.points) ||
            !result.points.length ||
            result.points.length > MAX_SLICE_SAMPLE_COUNT ||
            typeof result.positionLabel !== "string" ||
            result.positionLabel.length > 100 ||
            typeof result.valueLabel !== "string" ||
            result.valueLabel.length > 100 ||
            !result.points.every(
                (point, i) =>
                    point &&
                    Number.isSafeInteger(point.position) &&
                    point.position >= 0 &&
                    point.position < (length ?? 0) &&
                    (i === 0 ||
                        point.position > result.points[i - 1]!.position) &&
                    (point.value === null ||
                        (typeof point.value === "number" &&
                            Number.isFinite(point.value)))
            )
        ) {
            throw new Error("Plugin returned invalid slice data.");
        }

        if (result.positionAxis !== undefined) {
            if (
                result.positionAxis.values &&
                result.positionAxis.values.length !== length
            ) {
                throw new Error("Invalid slice coordinate dimensions.");
            }
            validateImageAxes({
                row: result.positionAxis,
                column: result.positionAxis
            });
            if (
                !Number.isFinite(
                    axisCoordinate(result.positionAxis, (length ?? 1) - 1)
                )
            ) {
                throw new Error("Plugin returned invalid slice coordinates.");
            }
        }
        return result;
    }

    /**
     * Validate source bounds and output location before opening a crop
     * produced by the owning plugin.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param directory - Local directory containing the relevant source or
     * generated files.
     * @param selection - Selected source bounds, indices, or coordinate
     * identifiers.
     * @param band - One-based source band or measurement selection.
     * @returns Validated source bounds and output location before opening a
     * crop produced by the owning plugin.
     */
    async crop(
        filePath: string,
        pluginId: string,
        directory: string,
        selection: ImageCrop,
        band?: number
    ): Promise<ImageInfo> {
        const image = this.openedImages.get(
            JSON.stringify([filePath, pluginId])
        );
        const plugin = this.plugins.find(item => item.manifest.id === pluginId);

        if (!image?.supportsCrop || !plugin?.implementation.crop) {
            throw new Error("Open an image with crop support first.");
        }

        const crop = validateCrop(selection, image.width, image.height);
        const output = await plugin.implementation.crop(
            filePath,
            directory,
            crop,
            rasterParameters(plugin.manifest.parameters, band)
        );

        if (
            typeof output !== "string" ||
            path.dirname(path.resolve(output)) !== path.resolve(directory) ||
            output === filePath
        ) {
            throw new Error("Plugin returned an invalid cropped image path.");
        }

        return this.open(output, pluginId, undefined, undefined, band);
    }

    /**
     * Ask installed readers to interpret sidecar schemas, retaining per-file
     * errors.
     *
     * @param attachments - Metadata documents attached to the source.
     * @param image - Source image information and its current viewing state.
     * @returns Ask installed readers to interpret sidecar schemas, retaining
     * per-file errors.
     */
    async interpretMetadata(
        attachments: MetadataAttachment[],
        image: MetadataImageContext
    ): Promise<MetadataAttachment[]> {
        return Promise.all(
            attachments.map(async item => {
                if (item.error) {
                    return item;
                }
                for (const plugin of this.plugins) {
                    if (!plugin.implementation.interpretMetadataAxes) {
                        continue;
                    }
                    try {
                        const parsed =
                            await plugin.implementation.interpretMetadataAxes(
                                item.data,
                                image
                            );
                        if (!parsed) {
                            continue;
                        }
                        const axes = validateImageAxes(parsed.axes);
                        if (
                            typeof parsed.schema !== "string" ||
                            parsed.schema.length > 100 ||
                            typeof parsed.automatic !== "boolean" ||
                            !Number.isSafeInteger(image.width) ||
                            !Number.isSafeInteger(image.height)
                        ) {
                            throw new Error(
                                "Invalid metadata axis interpretation."
                            );
                        }
                        for (const key of ["row", "column"] as const) {
                            if (
                                !Number.isFinite(
                                    axisCoordinate(
                                        axes[key],
                                        (key === "row"
                                            ? image.height!
                                            : image.width!) - 1
                                    )
                                )
                            ) {
                                throw new Error(
                                    "Axis coordinates exceed the supported numeric range."
                                );
                            }
                        }
                        return {
                            ...item,
                            axisInterpretation: {
                                axes,
                                schema: parsed.schema,
                                automatic: parsed.automatic,
                                width: image.width!,
                                height: image.height!
                            }
                        };
                    } catch (cause) {
                        return {
                            ...item,
                            axesError:
                                cause instanceof Error
                                    ? cause.message
                                    : String(cause)
                        };
                    }
                }
                return item;
            })
        );
    }

    /**
     * Reopen a band or channel only for an already opened source and a valid
     * one-based index.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param band - One-based source band or measurement selection.
     * @returns Reopen a band or channel only for an already opened source and
     * a valid one-based index.
     */
    async selectBand(
        filePath: string,
        pluginId: string,
        band: number
    ): Promise<ImageInfo> {
        const image = this.openedImages.get(
            JSON.stringify([filePath, pluginId])
        );
        if (
            !image?.rasterBandCount ||
            !Number.isSafeInteger(band) ||
            band < 1 ||
            band > image.rasterBandCount
        ) {
            throw new Error(
                "Select a valid band or channel of an opened image."
            );
        }
        return this.open(filePath, pluginId, undefined, undefined, band);
    }

    /**
     * Render source-value color limits only for an opened image advertising
     * that capability.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scale - Source clipping limits and ordered color palette, or
     * geometry scale.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param band - One-based source band or measurement selection.
     * @returns Rendered source-value color limits only for an opened image
     * advertising that capability.
     */
    async colorScale(
        filePath: string,
        pluginId: string,
        scale: ColorScale | undefined,
        scaling?: Scaling,
        band?: number
    ): Promise<ImageInfo> {
        const image = this.openedImages.get(
            JSON.stringify(
                band === undefined
                    ? [filePath, pluginId]
                    : [filePath, pluginId, band]
            )
        );

        if (!image?.supportsSourceColorScale) {
            throw new Error(
                "Open an image with source color scale support first."
            );
        }

        return this.open(
            filePath,
            pluginId,
            scaling,
            scale ? validateColorScale(scale) : undefined,
            band
        );
    }

    /**
     * Require a supported scaling mode before reopening through the original
     * decoder.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param colorScale - Source-unit clipping limits and ordered RGB palette.
     * @param band - One-based source band or measurement selection.
     * @returns Require a supported scaling mode before reopening through the
     * original decoder.
     */
    async rescale(
        filePath: string,
        pluginId: string,
        scaling: Scaling,
        colorScale?: ColorScale,
        band?: number
    ): Promise<ImageInfo> {
        const image = this.openedImages.get(
            JSON.stringify(
                band === undefined
                    ? [filePath, pluginId]
                    : [filePath, pluginId, band]
            )
        );

        if (!isScaling(scaling) || !image?.scalingOptions?.includes(scaling)) {
            throw new Error("Scaling is unavailable for this image.");
        }

        return this.open(filePath, pluginId, scaling, colorScale, band);
    }

    /**
     * Try matching decoders, validate their output, and register source
     * dimensions for later analysis reads.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param pluginId - Identifier of the installed plugin owning the source
     * or action.
     * @param scaling - Numerical representation requested for the source
     * samples.
     * @param colorScale - Source-unit clipping limits and ordered RGB palette.
     * @param band - One-based source band or measurement selection.
     * @param onProgress - Callback receiving completed work as an integer
     * percentage.
     * @returns Try matching decoders, validate their output, and register
     * source dimensions for later analysis reads.
     */
    async open(
        filePath: string,
        pluginId?: string,
        scaling?: Scaling,
        colorScale?: ColorScale,
        band?: number,
        onProgress?: (percent: number) => void
    ): Promise<ImageInfo> {
        if (!this.plugins.length) {
            throw new Error("Install an image plugin before opening images.");
        }

        const extension = path.extname(filePath).slice(1).toLowerCase();
        const tiff = ["tif", "tiff"].includes(extension);
        const raster = this.plugins.find(
            plugin =>
                plugin.manifest.id === "nova.raster" &&
                plugin.manifest.extensions.includes(extension)
        );
        const requestedPlugin = pluginId;
        const candidates = this.plugins.filter(
            plugin =>
                (plugin.manifest.extensions.includes(extension) ||
                    plugin.manifest.filenames?.some(
                        name =>
                            name.toLowerCase() ===
                            path.basename(filePath).toLowerCase()
                    ) ||
                    plugin.manifest.filenamePrefixes?.some(prefix =>
                        path
                            .basename(filePath)
                            .toLowerCase()
                            .startsWith(prefix.toLowerCase())
                    )) &&
                (!requestedPlugin || plugin.manifest.id === requestedPlugin)
        );

        if (tiff && !requestedPlugin && raster) {
            candidates.sort((a, b) => {
                const priority = (item: typeof a) => {
                    if (
                        !!item.manifest.imageTab &&
                        item.implementation.canOpen
                    ) {
                        return 2;
                    }
                    return Number(item === raster);
                };

                return priority(b) - priority(a);
            });
        }
        const failures: string[] = [];

        for (const { manifest, implementation } of candidates) {
            try {
                if (
                    implementation.canOpen &&
                    !(await implementation.canOpen(
                        filePath,
                        manifest.parameters ?? Object.freeze({})
                    ))
                ) {
                    continue;
                }

                const result = await implementation.open!(
                    filePath,
                    rasterParameters(manifest.parameters, band),
                    scaling,
                    colorScale ? validateColorScale(colorScale) : undefined,
                    onProgress
                );

                if (!result || typeof result !== "object") {
                    throw new Error("Invalid image result.");
                }

                if (
                    band !== undefined ||
                    result.rasterBand !== undefined ||
                    result.rasterBandCount !== undefined
                ) {
                    if (
                        !Number.isSafeInteger(result.rasterBand) ||
                        !Number.isSafeInteger(result.rasterBandCount) ||
                        result.rasterBand! < 1 ||
                        result.rasterBandCount! > MAX_SOURCE_BANDS ||
                        result.rasterBand! > result.rasterBandCount! ||
                        (band !== undefined && result.rasterBand !== band)
                    ) {
                        throw new Error("Invalid GeoTIFF band information.");
                    }
                }
                if (
                    result.sourceSelectorLabel !== undefined &&
                    (typeof result.sourceSelectorLabel !== "string" ||
                        !result.sourceSelectorLabel.trim() ||
                        result.sourceSelectorLabel.length > 100)
                ) {
                    throw new Error("Invalid source selector label.");
                }

                if (
                    result.rasterBandNames !== undefined &&
                    (!Array.isArray(result.rasterBandNames) ||
                        result.rasterBandNames.length !==
                            result.rasterBandCount ||
                        !result.rasterBandNames.every(
                            label =>
                                typeof label === "string" &&
                                label.trim().length > 0 &&
                                label.length <= 100
                        ))
                ) {
                    throw new Error("Invalid source measurement names.");
                }

                for (const field of ["metadata", "statistics"] as const) {
                    if (
                        result[field] !== undefined &&
                        (!result[field] ||
                            typeof result[field] !== "object" ||
                            Array.isArray(result[field]) ||
                            Object.keys(result[field]).length >
                                MAX_IMAGE_SUMMARY_FIELDS ||
                            !Object.entries(result[field]).every(
                                ([key, value]) =>
                                    key.length <=
                                        MAX_IMAGE_SUMMARY_KEY_LENGTH &&
                                    (value === null ||
                                        typeof value === "boolean" ||
                                        (typeof value === "number" &&
                                            Number.isFinite(value)) ||
                                        (typeof value === "string" &&
                                            value.length <=
                                                MAX_IMAGE_SUMMARY_VALUE_LENGTH))
                            ))
                    ) {
                        throw new Error(`Invalid image ${field}.`);
                    }
                }

                if (
                    result.media !== undefined &&
                    (!result.media ||
                        result.media.kind !== "video" ||
                        typeof result.media.mimeType !== "string" ||
                        result.media.mimeType !== videoFormat(filePath)?.mime)
                ) {
                    throw new Error("Invalid video media descriptor.");
                }

                for (const capability of [
                    "supportsSourcePixels",
                    "supportsSourceSlices",
                    "supportsSourceRegions",
                    "supportsPreviewStatistics",
                    "rasterizePreviewOnSave",
                    "supportsSourceColorScale",
                    "supportsNativeSave"
                ] as const) {
                    if (
                        result[capability] !== undefined &&
                        typeof result[capability] !== "boolean"
                    ) {
                        throw new Error(
                            `Invalid image capability: ${capability}.`
                        );
                    }
                }

                for (const dimension of [result.width, result.height]) {
                    if (
                        dimension !== undefined &&
                        (!Number.isSafeInteger(dimension) || dimension <= 0)
                    ) {
                        throw new Error("Invalid image dimensions.");
                    }
                }

                if (
                    result.previewDataUrl !== undefined &&
                    (typeof result.previewDataUrl !== "string" ||
                        result.previewDataUrl.length >
                            MAX_PREVIEW_DATA_URL_LENGTH ||
                        !/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(
                            result.previewDataUrl
                        ))
                ) {
                    throw new Error(
                        "Preview must be a PNG, JPEG, WebP, or SVG data URL under 32 MB."
                    );
                }

                if (scaling !== undefined && result.scaling !== scaling) {
                    throw new Error(
                        "Plugin did not return the requested scaling."
                    );
                }

                if (
                    result.scalingOptions !== undefined &&
                    (!Array.isArray(result.scalingOptions) ||
                        !result.scalingOptions.length ||
                        result.scalingOptions.length > 15 ||
                        !result.scalingOptions.every(isScaling) ||
                        !isScaling(result.scaling) ||
                        !result.scalingOptions.includes(result.scaling))
                ) {
                    throw new Error("Invalid image scaling options.");
                }

                if (
                    result.peakPower !== undefined &&
                    (typeof result.peakPower !== "number" ||
                        !Number.isFinite(result.peakPower) ||
                        result.peakPower < 0)
                ) {
                    throw new Error("Invalid image peak power.");
                }

                if (result.axisOptions !== undefined) {
                    if (
                        !result.axisOptions ||
                        typeof result.axisOptions !== "object" ||
                        Array.isArray(result.axisOptions)
                    ) {
                        throw new Error("Invalid axis options.");
                    }
                    for (const dimension of ["row", "column"] as const) {
                        if (result.axisOptions[dimension] !== undefined) {
                            validateAxisOptions(
                                result.axisOptions[dimension],
                                (dimension === "row"
                                    ? result.height
                                    : result.width) ?? 0
                            );
                        }
                    }
                }
                if (result.axes !== undefined) {
                    for (const dimension of ["row", "column"] as const) {
                        const axis = result.axes[dimension];

                        if (
                            axis?.values &&
                            axis.values.length !==
                                (dimension === "row"
                                    ? result.height
                                    : result.width)
                        ) {
                            throw new Error("Invalid image axis dimensions.");
                        }
                    }
                    validateImageAxes(result.axes);

                    if (
                        !result.width ||
                        !result.height ||
                        !Number.isFinite(
                            axisCoordinate(result.axes.row, result.height - 1)
                        ) ||
                        !Number.isFinite(
                            axisCoordinate(result.axes.column, result.width - 1)
                        )
                    ) {
                        throw new Error("Invalid image axis dimensions.");
                    }
                }

                if (
                    result.sourcePath !== undefined &&
                    (typeof result.sourcePath !== "string" ||
                        !path.isAbsolute(result.sourcePath))
                ) {
                    throw new Error("Invalid original source path.");
                }
                if (
                    result.sourceConfiguration !== undefined &&
                    (!result.sourceConfiguration ||
                        typeof result.sourceConfiguration !== "object" ||
                        Array.isArray(result.sourceConfiguration) ||
                        JSON.stringify(result.sourceConfiguration).length >
                            65536)
                ) {
                    throw new Error("Invalid source configuration.");
                }
                const info: ImageInfo = {
                    ...(result.media && {
                        media: {
                            kind: "video",
                            mimeType: result.media.mimeType
                        },
                        mediaUrl: videoFiles.register(
                            filePath,
                            result.media.mimeType
                        )
                    }),
                    ...(manifest.imageTab && { imageTab: manifest.imageTab }),
                    ...(result.supportsPreviewStatistics && {
                        supportsPreviewStatistics: true
                    }),
                    ...(result.rasterizePreviewOnSave && {
                        rasterizePreviewOnSave: true
                    }),
                    ...(result.supportsNativeSave === false && {
                        supportsNativeSave: false
                    }),
                    ...(result.productType && {
                        productType: result.productType
                    }),
                    ...(result.sourceSelectorLabel && {
                        sourceSelectorLabel: result.sourceSelectorLabel
                    }),
                    ...(result.rasterBandNames && {
                        rasterBandNames: result.rasterBandNames
                    }),
                    ...(result.rasterBand !== undefined && {
                        rasterBand: result.rasterBand,
                        rasterBandCount: result.rasterBandCount!
                    }),
                    ...((result.supportsSourceColorScale ??
                        !!manifest.imageTab) && {
                        supportsSourceColorScale: true
                    }),
                    ...(implementation.crop &&
                        result.supportsCrop !== false &&
                        !["CPHD", "CRSD"].includes(
                            String(result.metadata?.Format)
                        ) && { supportsCrop: true }),
                    ...(implementation.exportNumerical &&
                        result.supportsNumericalExport !== false && {
                            supportsNumericalExport: true
                        }),
                    ...(implementation.readRegion &&
                        result.supportsSourceRegions !== false && {
                            supportsSourceRegions: true
                        }),
                    ...(result.axisOptions && {
                        axisOptions: result.axisOptions
                    }),
                    ...(result.axes && { axes: result.axes }),
                    ...(implementation.readPixel &&
                        result.supportsSourcePixels !== false && {
                            supportsSourcePixels: true
                        }),
                    ...(result.scalingOptions && {
                        scalingOptions: result.scalingOptions,
                        scaling: result.scaling
                    }),
                    ...(implementation.readSlice &&
                        result.supportsSourceSlices !== false && {
                            supportsSourceSlices: true
                        }),
                    ...(result.statistics !== undefined && {
                        statistics: result.statistics
                    }),
                    ...(result.metadata !== undefined && {
                        metadata: result.metadata
                    }),
                    ...(result.sourcePath && { sourcePath: result.sourcePath }),
                    ...(result.sourceConfiguration && {
                        sourceConfiguration: result.sourceConfiguration
                    }),
                    name: path.basename(result.sourcePath ?? filePath),
                    path: filePath,
                    pluginId: manifest.id,
                    pluginName: manifest.name,
                    ...(result.width !== undefined && { width: result.width }),
                    ...(result.height !== undefined && {
                        height: result.height
                    }),
                    ...(result.previewDataUrl !== undefined && {
                        previewDataUrl: result.previewDataUrl
                    })
                };

                if (isStandardImage(info)) {
                    const format = standardImageFormat(filePath)!;
                    info.metadata = {
                        ...info.metadata,
                        Format: format.name,
                        "Image type":
                            format.name === "SVG" ? "Vector" : "Raster",
                        "MIME type": format.mime,
                        ...(["GIF", "WebP", "AVIF", "ICO"].includes(
                            format.name
                        ) && {
                            "Frame selection":
                                "First frame / default image (still)"
                        })
                    };
                }

                // These describe the opened file, including manifest files for multi-file products.
                const file = await stat(result.sourcePath ?? filePath).catch(
                    () => undefined
                );
                if (file?.isFile()) {
                    info.metadata = {
                        ...info.metadata,
                        "File size": formatFileSize(file.size),
                        "Last modified (UTC)": file.mtime.toISOString(),
                        // Filesystem birth time is distinct from scientific acquisition time.
                        "File created (UTC)":
                            file.birthtimeMs > 0
                                ? file.birthtime.toISOString()
                                : "Not available"
                    };
                }

                if (
                    result.productType !== undefined &&
                    (typeof result.productType !== "string" ||
                        !/^[a-z][a-z0-9-]{0,79}$/.test(result.productType))
                ) {
                    throw new Error("Invalid plugin product type.");
                }
                const sourceState = {
                    sourcePath: result.sourcePath ?? filePath,
                    supportsNativeSave: result.supportsNativeSave !== false,
                    ...(info.productType && { productType: info.productType }),
                    ...(info.rasterBandCount !== undefined && {
                        rasterBandCount: info.rasterBandCount
                    }),
                    ...(result.peakPower !== undefined && {
                        peakPower: result.peakPower
                    }),
                    supportsSourcePixels: !!info.supportsSourcePixels,
                    supportsCrop: !!info.supportsCrop,
                    supportsSourceSlices: !!info.supportsSourceSlices,
                    supportsSourceRegions: !!info.supportsSourceRegions,
                    supportsNumericalExport: !!info.supportsNumericalExport,
                    supportsSourceColorScale: !!info.supportsSourceColorScale,
                    width: info.width,
                    height: info.height,
                    ...(info.scalingOptions && {
                        scalingOptions: info.scalingOptions
                    })
                };
                this.openedImages.set(
                    JSON.stringify([filePath, manifest.id]),
                    sourceState
                );
                if (info.rasterBand !== undefined) {
                    this.openedImages.set(
                        JSON.stringify([
                            filePath,
                            manifest.id,
                            info.rasterBand
                        ]),
                        sourceState
                    );
                }

                const chain = await this.processingChains?.read(filePath);
                if (chain) {
                    info.processingChain = chain;
                }
                return info;
            } catch (cause) {
                failures.push(
                    `${manifest.name}: ${cause instanceof Error ? cause.message : String(cause)}`
                );
            }
        }

        throw new Error(
            failures.length
                ? failures.join("\n")
                : "No installed image plugin can open this file."
        );
    }
}

/**
 * Format decimal SI units consistently with kB/MB/GB labels (1 kB = 1,000
 * bytes).
 *
 * @param bytes - Bytes used by format file size.
 * @returns Formatted decimal SI units consistently with kB/MB/GB labels (1 kB
 * = 1,000 bytes).
 */
function formatFileSize(bytes: number): string {
    if (bytes < 1000) {
        return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
    }
    const units = ["kB", "MB", "GB", "TB", "PB"];
    const index = Math.min(
        units.length - 1,
        Math.floor(Math.log10(bytes) / 3) - 1
    );
    return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(bytes / 1000 ** (index + 1))} ${units[index]}`;
}
