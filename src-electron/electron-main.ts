import { PluginActionDialogService } from "./plugin-action-dialog";
import type {
    RibbonActionImage,
    MetadataImageContext,
    NumericalExportOptions,
    ColorScale,
    ImageCrop,
    PolygonPoint,
    Scaling,
    SliceOrientation
} from "@nova/plugin-sdk";
import { saveNumericalExport } from "./numerical-export";
import {
    classificationPolicyPath,
    loadClassificationPolicy
} from "./classification-policy";
import { videoFiles } from "./video-stream";
import { videoFormat } from "./electron-assets/video-formats";
import { decodeStandardImage } from "./electron-assets/standard-image";
import { standardImageFormat } from "../src/types/image-edit";
import { transformImage } from "./image-transform";
import type { ImageTransform } from "../src/types/image-edit";
import { colorizePixels } from "../src/utils/color-scale";
import type { ImageSaveOptions } from "../src/types/image-export";
import {
    ImageSaver,
    rasterExportExtensions,
    enviExtensions
} from "./image-save";
import { randomUUID } from "node:crypto";
import { DataImporter } from "./data-import";
import { isDataImportConfiguration } from "../src/types/data-import";
import { prepareImport, readMetadata } from "./image-import";
import type { ImageImportUpdate } from "../src/types/image-import";
import type { ImageInfo } from "../src/types/image";
import {
    BrowserWindow,
    app,
    dialog,
    nativeImage,
    screen,
    protocol,
    shell
} from "electron";
import { loadWindowState, saveWindowState } from "./window-state";
import { ImagePlugins } from "./image-plugins";
import { pluginDialogOptions } from "./plugin-dialogs";
import { PluginProductStore } from "./plugin-products";
import { ProcessingChains } from "./processing-chains";
import { WorkspaceDatabase } from "./workspace-database";
import path from "node:path";
import {
    mkdir,
    readFile,
    writeFile,
    rename,
    rm,
    access
} from "node:fs/promises";
import type {
    WorkspaceInfo,
    RestoredImageUpdate
} from "../src/types/workspace-document";
import os from "node:os";
import {
    registerQuasarRuntime,
    resolveElectronAssetsPath
} from "#q-app/electron/main";

// Streaming privilege lets Chromium media elements request byte ranges from local sources.
// Keep plugin development preferences and workspaces separate from normal usage.
if (import.meta.env.QUASAR_DEV) {
    app.setPath(
        "userData",
        path.resolve(
            process.env.NOVA_DEV_PROFILE ??
                path.join(app.getPath("appData"), "Nova-development")
        )
    );
}

protocol.registerSchemesAsPrivileged([
    {
        scheme: "nova-media",
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            stream: true,
            corsEnabled: true
        }
    }
]);

// needed in case process is undefined under Linux
const platform = process.platform || os.platform();
let quitRequested = false;

app.on("before-quit", () => {
    quitRequested = true;
});

/**
 * Create the desktop window, initialize document services, and register
 * renderer IPC handlers.
 */
async function createWindow() {
    let classificationPolicy;
    try {
        classificationPolicy = await loadClassificationPolicy(
            classificationPolicyPath(platform)
        );
    } catch (cause) {
        dialog.showErrorBox(
            "Nova classification policy",
            cause instanceof Error ? cause.message : String(cause)
        );
        app.quit();
        return;
    }
    const windowStatePath = path.join(
        app.getPath("userData"),
        "window-state.json"
    );
    const savedWindowState = await loadWindowState(windowStatePath, [
        screen.getPrimaryDisplay().workArea,
        ...screen
            .getAllDisplays()
            .filter(display => display.id !== screen.getPrimaryDisplay().id)
            .map(display => display.workArea)
    ]);
    /**
     * Initial window options
     */
    const mainWindow = new BrowserWindow({
        icon: resolveElectronAssetsPath("icons/nova.png"), // Windows and Linux
        width: savedWindowState?.width ?? 1000,
        height: savedWindowState?.height ?? 600,
        ...(savedWindowState
            ? { x: savedWindowState.x, y: savedWindowState.y }
            : {}),
        show: false,
        frame: platform === "darwin",
        ...(platform === "darwin"
            ? {
                  titleBarStyle: "hidden" as const,
                  trafficLightPosition: { x: 14, y: 11 }
              }
            : {}),
        minWidth: 640,
        minHeight: 420,
        useContentSize: false,
        webPreferences: {
            contextIsolation: true,
            // https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/electron-preload-script
            preload: path.join(import.meta.dirname, "electron-preload.cjs")
        }
    });

    // Preload reads policy synchronously so content cannot render before configured banners.
    mainWindow.webContents.ipc.on("classification:policy", event => {
        event.returnValue = classificationPolicy;
    });

    mainWindow.once("ready-to-show", () => {
        if (savedWindowState?.maximized) {
            mainWindow.maximize();
        }

        mainWindow.show();
    });

    /**
     * Read the native window state exposed to the custom title bar.
     */
    const windowState = () => ({
        maximized: mainWindow.isMaximized(),
        fullscreen: mainWindow.isFullScreen()
    });

    /**
     * Notify the renderer after native maximization or full-screen changes.
     */
    const publishWindowState = () => {
        mainWindow.webContents.send("window:state-changed", windowState());
    };

    mainWindow.on("maximize", publishWindowState);
    mainWindow.on("unmaximize", publishWindowState);
    mainWindow.on("enter-full-screen", publishWindowState);
    mainWindow.on("leave-full-screen", publishWindowState);
    mainWindow.webContents.ipc.handle("window:state", windowState);
    mainWindow.webContents.ipc.handle("window:minimize", () =>
        mainWindow.minimize()
    );
    mainWindow.webContents.ipc.handle("window:toggle-maximize", () => {
        if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
        } else {
            mainWindow.maximize();
        }

        return windowState();
    });
    mainWindow.webContents.ipc.handle("window:close", () => mainWindow.close());
    mainWindow.webContents.ipc.handle("window:developer-tools", () => {
        if (import.meta.env.QUASAR_DEV) {
            mainWindow.webContents.openDevTools();
        }
    });

    let helpWindow: BrowserWindow | undefined;

    mainWindow.webContents.ipc.handle("help:open", async () => {
        if (helpWindow && !helpWindow.isDestroyed()) {
            if (helpWindow.isMinimized()) {
                helpWindow.restore();
            }

            helpWindow.focus();
            return;
        }

        const manual = new BrowserWindow({
            title: "Nova User Manual",
            parent: mainWindow,
            icon: resolveElectronAssetsPath("icons/nova.png"),
            width: 1080,
            height: 780,
            minWidth: 640,
            minHeight: 420,
            show: false,
            autoHideMenuBar: true,
            webPreferences: {
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true
            }
        });
        helpWindow = manual;
        manual.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        manual.webContents.on("will-navigate", event => event.preventDefault());
        manual.on("closed", () => {
            helpWindow = undefined;
        });

        try {
            await manual.loadFile(resolveElectronAssetsPath("help/index.html"));
            if (!manual.isDestroyed()) {
                manual.show();
            }
        } catch (cause) {
            if (!manual.isDestroyed()) {
                manual.destroy();
            }
            throw cause;
        }
    });

    const workspace = new WorkspaceDatabase();
    const processingChains = new ProcessingChains(
        path.join(app.getPath("userData"), "processing-chains")
    );
    const imagePlugins = new ImagePlugins(
        path.join(app.getPath("userData"), "plugins"),
        resolveElectronAssetsPath("plugins"),
        import.meta.env.QUASAR_DEV && process.env.NOVA_DEV_PLUGINS_DIRECTORY
            ? path.resolve(process.env.NOVA_DEV_PLUGINS_DIRECTORY)
            : undefined,
        processingChains,
        path.join(app.getPath("userData"), "plugin-settings.json")
    );

    await imagePlugins.reload();
    const dataImporter = new DataImporter(
        path.join(app.getPath("userData"), "imports/data"),
        imagePlugins,
        request => mainWindow.webContents.send("data-import:request", request)
    );
    mainWindow.once("closed", () => dataImporter.cancel());
    mainWindow.webContents.on(
        "did-start-navigation",
        (_event, _url, inPlace, mainFrame) => {
            if (mainFrame && !inPlace) {
                dataImporter.cancel();
            }
        }
    );
    mainWindow.webContents.ipc.handle(
        "data-import:inspect",
        (_event, id: string, options?: unknown, preview = false) =>
            dataImporter.inspect(id, options, preview)
    );
    mainWindow.webContents.ipc.handle(
        "data-import:answer",
        (_event, id: string, config: unknown) => dataImporter.answer(id, config)
    );

    // Serialize document actions, including native dialogs and asynchronous backups.
    let numericalExport: AbortController | undefined;
    let pending: Promise<unknown> = Promise.resolve();
    let documentActions = 0;
    let closeConfirmed = false;
    let rendererReady = false;

    mainWindow.on("close", event => {
        numericalExport?.abort();
        dataImporter.cancel();
        if (
            !closeConfirmed &&
            rendererReady &&
            !mainWindow.webContents.isDestroyed()
        ) {
            event.preventDefault();
            mainWindow.webContents.send("workspace:flush");

            return;
        }

        if (documentActions) {
            event.preventDefault();
            void pending.then(() => mainWindow.close());
        }

        if (!event.defaultPrevented) {
            saveWindowState(windowStatePath, {
                ...mainWindow.getNormalBounds(),
                maximized: mainWindow.isMaximized()
            });
        }
    });
    mainWindow.on("closed", () => {
        helpWindow?.destroy();
        workspace.close();
    });
    mainWindow.webContents.ipc.handle("workspace:confirm-close", async () => {
        try {
            const proceed = await documentAction(async () => {
                if (!(await confirmWorkspaceReplacement())) {
                    return false;
                }
                if (!workspace.current?.path) {
                    await rememberWorkspace(null);
                    await rm(recoveryPath, { force: true });
                }
                return true;
            });
            if (!proceed) {
                quitRequested = false;
                return;
            }
            closeConfirmed = true;
            if (quitRequested) {
                void pending.then(() => app.quit());
            } else {
                mainWindow.close();
            }
        } catch (cause) {
            quitRequested = false;
            throw cause;
        }
    });

    /**
     * Serialize document operations and keep the window open until queued
     * work has finished.
     */
    function documentAction<T>(action: () => Promise<T> | T): Promise<T> {
        documentActions++;

        const result = pending.then(action).finally(() => {
            documentActions--;
        });

        pending = result.catch(() => undefined);

        return result;
    }

    const preferencesPath = path.join(app.getPath("userData"), "session.json");
    const recoveryPath = path.join(
        app.getPath("userData"),
        "untitled-workspace.nova"
    );
    let documentId = randomUUID();

    /**
     * Atomically persist the last workspace path used for session
     * restoration.
     */
    async function rememberWorkspace(
        filePath: string | null,
        untitled = false
    ) {
        await writeFile(
            `${preferencesPath}.tmp`,
            JSON.stringify({ lastWorkspace: filePath, untitled }),
            "utf8"
        );
        await rename(`${preferencesPath}.tmp`, preferencesPath);
    }

    /** Start a recoverable working document without asking for a filename. */
    async function newUntitledWorkspace(): Promise<WorkspaceInfo> {
        const created = await workspace.createUntitled(recoveryPath);
        documentId = randomUUID();
        await rememberWorkspace(null, true);
        return restoreWorkspace(created);
    }

    /** Assign a permanent filename on first save, then use that file for subsequent saves. */
    async function saveCurrentWorkspace(): Promise<WorkspaceInfo | null> {
        const current = workspace.current;
        if (!current) {
            return null;
        }
        let filePath = current.path;
        if (!filePath) {
            const result = await dialog.showSaveDialog(mainWindow, {
                title: "Save Workspace",
                defaultPath: "Untitled.nova",
                filters: [{ name: "Nova workspace", extensions: ["nova"] }]
            });
            if (result.canceled || !result.filePath) {
                return null;
            }
            filePath = path.extname(result.filePath)
                ? result.filePath
                : `${result.filePath}.nova`;
        }
        const destination = path.resolve(filePath);
        const reserved = path.resolve(recoveryPath);
        if (
            process.platform === "win32"
                ? destination.toLowerCase() === reserved.toLowerCase()
                : destination === reserved
        ) {
            throw new Error(
                "Choose a workspace file outside Nova's recovery location."
            );
        }
        const saved = { ...(await workspace.save(filePath)), documentId };
        mainWindow.webContents.send("workspace:identity", saved);
        await rememberWorkspace(filePath);
        if (path.resolve(filePath) !== path.resolve(recoveryPath)) {
            await rm(recoveryPath, { force: true });
        }
        return saved;
    }

    /** Protect populated untitled work before New, Open, Close, or application exit. */
    async function confirmWorkspaceReplacement(): Promise<boolean> {
        if (
            !workspace.current ||
            workspace.current.path ||
            !workspace.readWorkspace().length
        ) {
            return true;
        }
        const { response } = await dialog.showMessageBox(mainWindow, {
            type: "question",
            title: "Unsaved workspace",
            message: "Save this workspace before continuing?",
            detail: "Your images and layout have not been saved to a workspace file.",
            buttons: ["Save Workspace", "Discard", "Cancel"],
            defaultId: 0,
            cancelId: 2,
            noLink: true
        });
        if (response === 0) {
            return !!(await saveCurrentWorkspace());
        }
        return response === 1;
    }

    /**
     * Create loading placeholders for saved image windows before their
     * readers finish.
     */
    function restoreWorkspace(info: WorkspaceInfo): WorkspaceInfo {
        return {
            ...info,
            documentId,
            workspace: workspace.readWorkspace().map(saved => ({
                ...saved,
                loading: true,
                image: {
                    name: path.basename(
                        isDataImportConfiguration(saved.sourceConfiguration)
                            ? saved.sourceConfiguration.source
                            : saved.path
                    ),
                    path: saved.path,
                    pluginId: saved.pluginId,
                    pluginName: saved.pluginId,
                    ...(saved.metadataFiles?.length
                        ? {
                              attachedMetadata: saved.metadataFiles.map(
                                  file => ({
                                      path: file,
                                      name: path.basename(file)
                                  })
                              )
                          }
                        : {})
                }
            }))
        };
    }

    mainWindow.webContents.ipc.handle("workspace:load-images", () =>
        documentAction(async () => {
            const updates: RestoredImageUpdate[] = [];

            for (const saved of workspace.readWorkspace()) {
                let update;

                try {
                    const sourcePath = isDataImportConfiguration(
                        saved.sourceConfiguration
                    )
                        ? await dataImporter.materialize(
                              saved.sourceConfiguration
                          )
                        : saved.path;
                    const image = await imagePlugins.open(
                        sourcePath,
                        saved.pluginId,
                        saved.scaling,
                        saved.colorScale,
                        saved.rasterBand,
                        percent =>
                            mainWindow.webContents.send(
                                "image:load-progress",
                                saved.path,
                                percent
                            )
                    );

                    if (saved.metadataFiles?.length) {
                        image.attachedMetadata =
                            await imagePlugins.interpretMetadata(
                                await Promise.all(
                                    saved.metadataFiles.map(readMetadata)
                                ),
                                image
                            );
                    }

                    update = { id: saved.id, image };
                } catch (cause) {
                    update = {
                        id: saved.id,
                        error:
                            cause instanceof Error
                                ? cause.message
                                : "Unable to restore image."
                    };
                }

                updates.push(update);

                if (!mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send(
                        "workspace:image-restored",
                        update
                    );
                }
            }

            return updates;
        })
    );
    mainWindow.webContents.ipc.handle(
        "workspace:save",
        (
            _event,
            filePath: string | null,
            windows: unknown,
            requestedId?: string
        ) =>
            documentAction(async () => {
                if (
                    workspace.current?.path !== filePath ||
                    (requestedId !== undefined && requestedId !== documentId)
                ) {
                    throw new Error(
                        "The workspace has changed; workspace was not saved."
                    );
                }

                await workspace.saveWorkspace(windows);
                if (!workspace.current?.path) {
                    await workspace.saveCopy(recoveryPath);
                }
            })
    );
    mainWindow.webContents.ipc.handle(
        "workspace:save-file",
        (_event, requestedId?: string) =>
            documentAction(async () => {
                if (requestedId !== undefined && requestedId !== documentId) {
                    throw new Error(
                        "The workspace has changed; workspace was not saved."
                    );
                }
                return saveCurrentWorkspace();
            })
    );
    mainWindow.webContents.ipc.handle("workspace:restore-last", () =>
        documentAction(async () => {
            rendererReady = true;
            if (workspace.current) {
                return restoreWorkspace(workspace.current);
            }
            let session: { lastWorkspace?: unknown; untitled?: unknown };
            try {
                session = JSON.parse(await readFile(preferencesPath, "utf8"));
            } catch (cause) {
                if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
                    return newUntitledWorkspace();
                }
                throw new Error(
                    "Unable to read the previous application session."
                );
            }
            if (session.untitled === true) {
                try {
                    await access(recoveryPath);
                } catch (cause) {
                    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
                        return newUntitledWorkspace();
                    }
                    throw cause;
                }
                try {
                    const restored = await workspace.open(recoveryPath, true);
                    documentId = randomUUID();
                    return restoreWorkspace(restored);
                } catch (cause) {
                    // Keep a damaged recovery available for manual recovery instead of overwriting it with New.
                    const preserved = `${recoveryPath}.unreadable-${Date.now()}`;
                    await rename(recoveryPath, preserved);
                    throw new Error(
                        `Unable to recover the untitled workspace. A copy was preserved at ${preserved}: ${cause instanceof Error ? cause.message : String(cause)}`
                    );
                }
            }
            if (
                typeof session.lastWorkspace !== "string" ||
                !session.lastWorkspace
            ) {
                return newUntitledWorkspace();
            }
            try {
                const restored = await workspace.open(session.lastWorkspace);
                documentId = randomUUID();
                return restoreWorkspace(restored);
            } catch (cause) {
                throw new Error(
                    `Unable to reopen ${session.lastWorkspace}: ${cause instanceof Error ? cause.message : String(cause)}`
                );
            }
        })
    );
    mainWindow.webContents.ipc.handle("workspace:new", () =>
        documentAction(async () =>
            (await confirmWorkspaceReplacement())
                ? newUntitledWorkspace()
                : null
        )
    );
    mainWindow.webContents.ipc.handle(
        "image:plugins",
        () => imagePlugins.status
    );
    mainWindow.webContents.ipc.handle(
        "plugin:save-settings",
        (_event, values: unknown) => imagePlugins.saveSettings(values)
    );
    mainWindow.webContents.ipc.handle(
        "plugin:browse-setting",
        async (_event, pluginId: string, key: string) => {
            const kind = imagePlugins.settingsPathKind(pluginId, key);
            const result = await dialog.showOpenDialog(mainWindow, {
                properties: [
                    kind === "directory" ? "openDirectory" : "openFile"
                ]
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
        }
    );
    mainWindow.webContents.ipc.handle("plugin:open-directory", async () => {
        const directory = path.join(app.getPath("userData"), "plugins");
        await mkdir(directory, { recursive: true });
        const error = await shell.openPath(directory);
        if (error) {
            throw new Error(error);
        }
    });
    let ribbonOperation:
        | { id: string; controller: AbortController }
        | undefined;
    const actionDialogs = new PluginActionDialogService(config =>
        mainWindow.webContents.send("plugin:configure-action", config)
    );
    mainWindow.webContents.ipc.handle(
        "plugin:configure-answer",
        (_event, values) => {
            if (values === null) {
                ribbonOperation?.controller.abort();
            }
            return actionDialogs.answer(values);
        }
    );
    mainWindow.webContents.ipc.handle(
        "plugin:configure-preview",
        (_event, values, render) => actionDialogs.preview(values, render)
    );
    mainWindow.webContents.ipc.handle(
        "plugin:cancel-ribbon-action",
        (_event, id: string) => {
            if (!ribbonOperation || ribbonOperation.id !== id) {
                return false;
            }
            ribbonOperation.controller.abort();
            return true;
        }
    );
    mainWindow.webContents.ipc.handle(
        "plugin:ribbon-action",
        (
            _event,
            pluginId: string,
            actionId: string,
            activeImage?: RibbonActionImage | null,
            operationId?: string
        ) =>
            documentAction(async () => {
                if (
                    typeof pluginId !== "string" ||
                    typeof actionId !== "string"
                ) {
                    throw new Error("Invalid ribbon action.");
                }

                if (
                    typeof operationId !== "string" ||
                    operationId.length > 100
                ) {
                    throw new Error("Invalid plugin operation identity.");
                }
                const controller = new AbortController();
                ribbonOperation = { id: operationId, controller };
                let percent = 0;
                const report = (progress: {
                    percent: number;
                    message: string;
                }) => {
                    if (
                        controller.signal.aborted ||
                        mainWindow.webContents.isDestroyed() ||
                        !Number.isFinite(progress.percent) ||
                        typeof progress.message !== "string"
                    ) {
                        return;
                    }
                    percent = Math.max(
                        percent,
                        Math.min(95, Math.max(0, progress.percent))
                    );
                    mainWindow.webContents.send(
                        "plugin:action-progress",
                        operationId,
                        {
                            percent,
                            message: progress.message.slice(0, 500)
                        }
                    );
                };
                const products = new PluginProductStore(
                    path.join(app.getPath("userData"), "generated-products")
                );
                let completed: string[] = [];
                try {
                    const result = await imagePlugins.executeRibbonAction(
                        pluginId,
                        actionId,
                        {
                            workspacePath: workspace.current
                                ? (workspace.current.path ?? recoveryPath)
                                : null,
                            activeImage: activeImage ?? null,
                            operation: { signal: controller.signal, report },
                            dialogs: {
                                configure: (config, preview) =>
                                    actionDialogs.configure(
                                        config,
                                        preview,
                                        controller.signal
                                    )
                            },
                            products: {
                                allocate: filename =>
                                    products.allocate(filename)
                            },
                            files: {
                                async open(options) {
                                    const result = await dialog.showOpenDialog(
                                        mainWindow,
                                        {
                                            ...pluginDialogOptions(options),
                                            properties: ["openFile"]
                                        }
                                    );
                                    return result.canceled
                                        ? null
                                        : (result.filePaths[0] ?? null);
                                },
                                async save(options) {
                                    const result = await dialog.showSaveDialog(
                                        mainWindow,
                                        {
                                            ...pluginDialogOptions(options)
                                        }
                                    );
                                    return result.canceled
                                        ? null
                                        : (result.filePath ?? null);
                                }
                            }
                        }
                    );
                    controller.signal.throwIfAborted();
                    if (result.processingChain && result.outputFiles?.length) {
                        await processingChains.register(result.processingChain);
                    }
                    controller.signal.throwIfAborted();
                    completed = result.outputFiles ?? [];
                    report({
                        percent: 95,
                        message: "Opening generated products…"
                    });
                    return result;
                } catch (cause) {
                    if (controller.signal.aborted) {
                        return { cancelled: true };
                    }
                    throw cause;
                } finally {
                    try {
                        await products.finish(completed);
                    } finally {
                        actionDialogs.answer(null);
                        ribbonOperation = undefined;
                    }
                }
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:band",
        (_event, filePath: string, pluginId: string, band: number) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error(
                        "Open a source image before selecting a band or measurement."
                    );
                }
                return imagePlugins.selectBand(filePath, pluginId, band);
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:region",
        (
            _event,
            filePath: string,
            pluginId: string,
            polygon: PolygonPoint[],
            scaling?: Scaling,
            band?: number
        ) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error(
                        "Open a workspace before selecting image regions."
                    );
                }

                return imagePlugins.readRegion(
                    filePath,
                    pluginId,
                    polygon,
                    scaling,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:raw-metadata",
        (_event, filePath: string, pluginId: string, band?: number) =>
            documentAction(() =>
                imagePlugins.rawMetadata(filePath, pluginId, band)
            )
    );
    mainWindow.webContents.ipc.handle(
        "image:pixel",
        (
            _event,
            filePath: string,
            pluginId: string,
            row: number,
            column: number,
            scaling?: Scaling,
            band?: number
        ) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error(
                        "Open a workspace before inspecting pixels."
                    );
                }

                return imagePlugins.readPixel(
                    filePath,
                    pluginId,
                    row,
                    column,
                    scaling,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:export-numerical",
        async (_event, source: string, options: NumericalExportOptions) => {
            if (numericalExport) {
                throw new Error("A numerical export is already running.");
            }
            const operation = new AbortController();
            numericalExport = operation;
            try {
                return await documentAction(async () => {
                    operation.signal.throwIfAborted();
                    if (
                        !workspace.current ||
                        typeof source !== "string" ||
                        !path.isAbsolute(source) ||
                        !options ||
                        typeof options.pluginId !== "string"
                    ) {
                        throw new Error(
                            "Open a scientific image before exporting numerical data."
                        );
                    }
                    let compressed = true;
                    return await saveNumericalExport(
                        source,
                        async () => {
                            const result = await dialog.showSaveDialog(
                                mainWindow,
                                {
                                    title: `Export numerical data (${options.scaling ?? "amplitude"})`,
                                    defaultPath: path.join(
                                        path.dirname(source),
                                        `${path.parse(source).name}-values.npz`
                                    ),
                                    filters: [
                                        {
                                            name: "CSV numerical samples with metadata",
                                            extensions: ["csv"]
                                        },
                                        {
                                            name: "NPZ — compressed with metadata",
                                            extensions: ["npz"]
                                        },
                                        {
                                            name: "NPZ — uncompressed with metadata",
                                            extensions: ["uncompressed.npz"]
                                        }
                                    ],
                                    properties: [
                                        "showOverwriteConfirmation",
                                        "createDirectory"
                                    ]
                                }
                            );
                            // Electron does not expose the selected save-dialog filter.
                            // Preserve the compound suffix to identify uncompressed NPZ.
                            compressed = !result.filePath
                                ?.toLowerCase()
                                .endsWith(".uncompressed.npz");
                            return result.canceled
                                ? null
                                : (result.filePath ?? null);
                        },
                        target =>
                            imagePlugins.exportNumerical(
                                source,
                                target,
                                { ...options, compressed },
                                operation.signal,
                                percent =>
                                    mainWindow?.webContents.send(
                                        "image:numerical-export-progress",
                                        percent
                                    )
                            ),
                        operation.signal
                    );
                });
            } catch (cause) {
                if (
                    operation.signal.aborted &&
                    cause instanceof Error &&
                    cause.name === "AbortError"
                ) {
                    return null;
                }
                throw cause;
            } finally {
                if (numericalExport === operation) {
                    numericalExport = undefined;
                }
            }
        }
    );
    // Cancellation must bypass the document queue that the export itself occupies.
    mainWindow.webContents.ipc.handle("image:cancel-numerical-export", () => {
        numericalExport?.abort();
    });

    const imageSaver = new ImageSaver();

    mainWindow.webContents.ipc.handle(
        "image:save",
        (_event, filePath: string, options: ImageSaveOptions = {}) =>
            documentAction(() =>
                imageSaver
                    .save(
                        filePath,
                        async suggestedPath => {
                            const originalSource =
                                imagePlugins.originalSourcePath(
                                    filePath,
                                    options.pluginId
                                );
                            const extension = path
                                .extname(filePath)
                                .slice(1)
                                .toLowerCase();
                            const pairedSource =
                                enviExtensions.has(`.${extension}`) ||
                                !imagePlugins.canSaveNative(
                                    filePath,
                                    options.pluginId
                                );
                            const nativeExtensions = [
                                "sidd",
                                "sicd",
                                "nitf",
                                "ntf"
                            ].includes(extension)
                                ? [...new Set([extension, "nitf", "ntf"])]
                                : pairedSource
                                  ? []
                                  : [extension];
                            const result = await dialog.showSaveDialog(
                                mainWindow,
                                {
                                    title: videoFormat(filePath)
                                        ? "Export Video"
                                        : "Export Image",
                                    defaultPath: pairedSource
                                        ? path.join(
                                              path.dirname(originalSource),
                                              `${path.parse(originalSource).name}.png`
                                          )
                                        : suggestedPath,
                                    filters: videoFormat(filePath)
                                        ? [
                                              {
                                                  name: "Original video",
                                                  extensions: [extension]
                                              }
                                          ]
                                        : [
                                              {
                                                  name: "Supported image formats",
                                                  extensions: [
                                                      ...new Set([
                                                          ...nativeExtensions.filter(
                                                              Boolean
                                                          ),
                                                          ...rasterExportExtensions
                                                      ])
                                                  ]
                                              },
                                              {
                                                  name: "PNG image",
                                                  extensions: ["png"]
                                              },
                                              {
                                                  name: "JPEG image",
                                                  extensions: ["jpg", "jpeg"]
                                              },
                                              {
                                                  name: "TIFF image",
                                                  extensions: ["tif", "tiff"]
                                              },
                                              {
                                                  name: "BMP image",
                                                  extensions: ["bmp"]
                                              },
                                              {
                                                  name: "WebP image",
                                                  extensions: ["webp"]
                                              }
                                          ],
                                    properties: [
                                        "showOverwriteConfirmation",
                                        "createDirectory"
                                    ]
                                }
                            );

                            return result.canceled
                                ? null
                                : (result.filePath ?? null);
                        },
                        async (source, output) => {
                            if (videoFormat(source)) {
                                throw new Error(
                                    "Video export preserves the original container. Use Capture Frame to export a PNG; video conversion is not supported."
                                );
                            }
                            const extension = path
                                .extname(output)
                                .toLowerCase();
                            const vector = options.pluginId === "nova.vector";
                            const standard =
                                !options.sourceValues &&
                                (!options.pluginId ||
                                    ["nova.raster", "nova.vector"].includes(
                                        options.pluginId
                                    ));
                            let raster =
                                vector && options.svgRaster
                                    ? nativeImage.createFromDataURL(
                                          options.svgRaster
                                      )
                                    : standard &&
                                        standardImageFormat(source) &&
                                        !vector
                                      ? await decodeStandardImage(source)
                                      : standard
                                        ? nativeImage.createFromPath(source)
                                        : undefined;

                            if (
                                raster &&
                                !raster.isEmpty() &&
                                options.colorScale &&
                                !vector &&
                                [".png", ".jpg", ".jpeg"].includes(extension)
                            ) {
                                const size = raster.getSize();
                                const bytes = raster.toBitmap();
                                const rgba = new Uint8ClampedArray(bytes);

                                for (let i = 0; i < rgba.length; i += 4) {
                                    [rgba[i], rgba[i + 2]] = [
                                        rgba[i + 2]!,
                                        rgba[i]!
                                    ];
                                }
                                colorizePixels(rgba, options.colorScale);
                                for (let i = 0; i < rgba.length; i += 4) {
                                    [rgba[i], rgba[i + 2]] = [
                                        rgba[i + 2]!,
                                        rgba[i]!
                                    ];
                                }
                                raster = nativeImage.createFromBitmap(
                                    Buffer.from(rgba),
                                    size
                                );
                            }

                            if (
                                raster &&
                                !raster.isEmpty() &&
                                [".png", ".jpg", ".jpeg"].includes(extension)
                            ) {
                                await writeFile(
                                    output,
                                    extension === ".png"
                                        ? raster.toPNG()
                                        : raster.toJPEG(95),
                                    { flag: "wx" }
                                );
                                return;
                            }

                            if (vector) {
                                if (!raster || raster.isEmpty()) {
                                    throw new Error(
                                        "Unable to rasterize the SVG for export."
                                    );
                                }

                                const intermediate = `${output}.png`;

                                try {
                                    await writeFile(
                                        intermediate,
                                        raster.toPNG(),
                                        {
                                            flag: "wx"
                                        }
                                    );
                                    await imagePlugins.exportRaster(
                                        intermediate,
                                        output
                                    );
                                } finally {
                                    await rm(intermediate, { force: true });
                                }
                            } else {
                                await imagePlugins.exportRaster(
                                    source,
                                    output,
                                    options.scaling,
                                    options.colorScale,
                                    options.rasterBand
                                );
                            }
                        },
                        !!options.colorScale,
                        imagePlugins.canSaveNative(filePath, options.pluginId)
                    )
                    .then(async saved => {
                        if (saved) {
                            await processingChains.copy(filePath, saved);
                        }
                        return saved;
                    })
            )
    );
    mainWindow.webContents.ipc.handle(
        "image:editor-source",
        async (_event, filePath: string) => {
            const extension = path.extname(filePath).toLowerCase();
            if (!standardImageFormat(filePath) || extension === ".svg") {
                throw new Error("Unsupported eyedropper source.");
            }
            if ([".png", ".jpg", ".jpeg"].includes(extension)) {
                return `data:image/${extension === ".png" ? "png" : "jpeg"};base64,${(await readFile(filePath)).toString("base64")}`;
            }
            return (await decodeStandardImage(filePath)).toDataURL();
        }
    );
    mainWindow.webContents.ipc.handle(
        "image:edit",
        (_event, filePath: string, png: string) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before editing images.");
                }
                if (
                    (!standardImageFormat(filePath) &&
                        !videoFormat(filePath)) ||
                    typeof png !== "string" ||
                    !png.startsWith("data:image/png;base64,") ||
                    png.length > 360_000_000
                ) {
                    throw new Error("Invalid edited image.");
                }
                const bytes = Buffer.from(
                    png.slice("data:image/png;base64,".length),
                    "base64"
                );
                // Validate the PNG header and dimensions before asking the native decoder to allocate it.
                if (
                    bytes.length < 33 ||
                    bytes.subarray(0, 8).toString("hex") !==
                        "89504e470d0a1a0a" ||
                    bytes.toString("ascii", 12, 16) !== "IHDR"
                ) {
                    throw new Error("Invalid PNG image.");
                }
                const width = bytes.readUInt32BE(16),
                    height = bytes.readUInt32BE(20);
                if (
                    !width ||
                    !height ||
                    width > 16384 ||
                    height > 16384 ||
                    width * height > 64_000_000 ||
                    nativeImage.createFromBuffer(bytes).isEmpty()
                ) {
                    throw new Error("Invalid or oversized edited image.");
                }
                const directory = path.join(
                    app.getPath("userData"),
                    "edited-images",
                    randomUUID()
                );
                await mkdir(directory, { recursive: true });
                const output = path.join(
                    directory,
                    `${path.parse(filePath).name}.png`
                );
                await writeFile(output, bytes, { flag: "wx" });
                return imagePlugins.open(output);
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:transform",
        (
            _event,
            filePath: string,
            operation: ImageTransform,
            width: number,
            height: number
        ) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before editing images.");
                }
                const directory = path.join(
                    app.getPath("userData"),
                    "edited-images",
                    randomUUID()
                );
                await mkdir(directory, { recursive: true });
                return imagePlugins.open(
                    await transformImage(
                        filePath,
                        directory,
                        operation,
                        width,
                        height
                    )
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:crop",
        (
            _event,
            filePath: string,
            pluginId: string,
            selection: ImageCrop,
            band?: number
        ) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before cropping images.");
                }

                const directory = path.join(
                    app.getPath("userData"),
                    "cropped-images",
                    randomUUID()
                );

                await mkdir(directory, { recursive: true });

                return imagePlugins.crop(
                    filePath,
                    pluginId,
                    directory,
                    selection,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:color-scale",
        (
            _event,
            filePath: string,
            pluginId: string,
            scale: ColorScale | undefined,
            scaling?: Scaling,
            band?: number
        ) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error(
                        "Open an image before changing its color scale."
                    );
                }

                return imagePlugins.colorScale(
                    filePath,
                    pluginId,
                    scale,
                    scaling,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:scaling",
        (
            _event,
            filePath: string,
            pluginId: string,
            scaling: Scaling,
            colorScale?: ColorScale,
            band?: number
        ) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before scaling images.");
                }

                return imagePlugins.rescale(
                    filePath,
                    pluginId,
                    scaling,
                    colorScale,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:slice",
        (
            _event,
            filePath: string,
            pluginId: string,
            orientation: SliceOrientation,
            index: number,
            scaling?: Scaling,
            band?: number
        ) =>
            documentAction(() => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before slicing images.");
                }

                return imagePlugins.readSlice(
                    filePath,
                    pluginId,
                    orientation,
                    index,
                    scaling,
                    band
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:attach-metadata",
        (_event, imagePath: string, context?: MetadataImageContext) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error(
                        "Open a workspace before attaching metadata."
                    );
                }

                const result = await dialog.showOpenDialog(mainWindow, {
                    title: "Attach JSON metadata",
                    defaultPath: path.dirname(imagePath),
                    filters: [{ name: "JSON metadata", extensions: ["json"] }],
                    properties: ["openFile", "multiSelections"]
                });

                if (result.canceled || !result.filePaths.length) {
                    return null;
                }

                if (result.filePaths.length > 32) {
                    throw new Error(
                        "Attach at most 32 metadata files per image."
                    );
                }

                const attachments = await Promise.all(
                    result.filePaths.map(readMetadata)
                );
                const failures = attachments.filter(item => item.error);

                if (failures.length) {
                    throw new Error(
                        failures
                            .map(item => `${item.name}: ${item.error}`)
                            .join("\n")
                    );
                }

                return imagePlugins.interpretMetadata(
                    attachments,
                    context ?? { name: path.basename(imagePath) }
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:import",
        (_event, paths?: string | string[]) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error(
                        "Open or create a workspace before opening images."
                    );
                }

                const extensions = new Set(
                    imagePlugins.status.plugins.flatMap(
                        plugin => plugin.extensions
                    )
                );

                const filenamePrefixes = imagePlugins.status.plugins.flatMap(
                    plugin => plugin.filenamePrefixes ?? []
                );

                const filenames = imagePlugins.status.plugins.flatMap(
                    plugin => plugin.filenames ?? []
                );

                if (
                    !extensions.size &&
                    !filenamePrefixes.length &&
                    !filenames.length
                ) {
                    throw new Error(
                        "Install an image plugin before opening images."
                    );
                }

                const selected =
                    paths === undefined
                        ? await dialog.showOpenDialog(mainWindow, {
                              title: "Add images or ZIP",
                              filters: [
                                  {
                                      name: "Images, ZIP and metadata",
                                      extensions:
                                          filenamePrefixes.length ||
                                          filenames.length
                                              ? ["*"]
                                              : [...extensions, "zip", "json"]
                                  },
                                  ...imagePlugins.filters,
                                  { name: "ZIP archives", extensions: ["zip"] },
                                  {
                                      name: "JSON metadata",
                                      extensions: ["json"]
                                  }
                              ],
                              properties: ["openFile", "multiSelections"]
                          })
                        : {
                              canceled: false,
                              filePaths:
                                  typeof paths === "string" ? [paths] : paths
                          };

                if (selected.canceled || !selected.filePaths.length) {
                    return { errors: [] };
                }

                if (
                    !Array.isArray(selected.filePaths) ||
                    selected.filePaths.length > 1000 ||
                    !selected.filePaths.every(
                        file => typeof file === "string" && file.length > 0
                    )
                ) {
                    throw new Error("Invalid image selection.");
                }

                const batch = await prepareImport(
                    selected.filePaths,
                    path.join(app.getPath("userData"), "imports"),
                    extensions,
                    filenamePrefixes,
                    filenames,
                    files => imagePlugins.importCompanions(files)
                );

                if (batch.entries.length > 1000) {
                    throw new Error("Import at most 1,000 images at a time.");
                }

                const updates: ImageImportUpdate[] = [];

                /**
                 * Publish an image import update and retain it for
                 * reconciliation with the final IPC response.
                 */
                const send = (update: ImageImportUpdate) => {
                    updates.push(update);

                    if (!mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send(
                            "image:import-update",
                            update
                        );
                    }
                };

                for (const [index, entry] of batch.entries.entries()) {
                    const originalPath = entry.filePath;
                    let importedBand: number | undefined;
                    if (await dataImporter.needsConfiguration(entry.filePath)) {
                        const configuration = await dataImporter.request(
                            entry.filePath
                        );
                        if (!configuration) {
                            continue;
                        }
                        entry.filePath =
                            await dataImporter.materialize(configuration);
                        importedBand = dataImporter.initialBand(configuration);
                    }
                    const key = `${index}:${entry.filePath}`;
                    const loading: ImageInfo = {
                        name: path.basename(originalPath),
                        path: entry.filePath,
                        pluginId: "",
                        pluginName: "Loading…"
                    };

                    send({ key, status: "loading", image: loading });

                    try {
                        const image = await imagePlugins.open(
                            entry.filePath,
                            undefined,
                            undefined,
                            undefined,
                            importedBand,
                            percent =>
                                mainWindow.webContents.send(
                                    "image:load-progress",
                                    entry.filePath,
                                    percent
                                )
                        );

                        if (entry.metadata.length) {
                            image.attachedMetadata =
                                await imagePlugins.interpretMetadata(
                                    entry.metadata,
                                    image
                                );
                        }

                        send({ key, status: "ready", image });
                    } catch (cause) {
                        const error =
                            cause instanceof Error
                                ? cause.message
                                : String(cause);

                        batch.errors.push(`${loading.name}: ${error}`);
                        send({ key, status: "error", error });
                    }
                }

                return { errors: batch.errors, updates };
            })
    );
    mainWindow.webContents.ipc.handle(
        "image:open",
        (_event, droppedPath?: string) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error(
                        "Open or create a workspace before opening images."
                    );
                }

                if (!imagePlugins.filters.length) {
                    throw new Error(
                        "Install an image plugin before opening images."
                    );
                }

                const result =
                    droppedPath === undefined
                        ? await dialog.showOpenDialog(mainWindow, {
                              title: "Open image",
                              filters: imagePlugins.filters,
                              properties: ["openFile"]
                          })
                        : { canceled: false, filePaths: [droppedPath] };
                const filePath = result.filePaths[0];

                if (result.canceled || !filePath) {
                    return null;
                }

                mainWindow.webContents.send("image:loading", {
                    name: path.basename(filePath),
                    path: filePath,
                    pluginId: "",
                    pluginName: "Loading…"
                });

                let configuredPath = filePath;
                let configuredBand: number | undefined;
                if (await dataImporter.needsConfiguration(filePath)) {
                    const configuration = await dataImporter.request(
                        path.resolve(filePath)
                    );
                    if (!configuration) {
                        return null;
                    }
                    configuredPath =
                        await dataImporter.materialize(configuration);
                    configuredBand = dataImporter.initialBand(configuration);
                }
                return imagePlugins.open(
                    configuredPath,
                    undefined,
                    undefined,
                    undefined,
                    configuredBand,
                    percent =>
                        mainWindow.webContents.send(
                            "image:load-progress",
                            filePath,
                            percent
                        )
                );
            })
    );
    mainWindow.webContents.ipc.handle(
        "workspace:open",
        (_event, droppedPath?: string) =>
            documentAction(async () => {
                const result =
                    droppedPath === undefined
                        ? await dialog.showOpenDialog(mainWindow, {
                              title: "Open workspace",
                              filters: [
                                  {
                                      name: "Nova workspace",
                                      extensions: ["nova"]
                                  }
                              ],
                              properties: ["openFile"]
                          })
                        : { canceled: false, filePaths: [droppedPath] };
                const filePath = result.filePaths[0];

                if (result.canceled || !filePath) {
                    return null;
                }

                if (!(await confirmWorkspaceReplacement())) {
                    return null;
                }
                const opened = await workspace.open(filePath);
                documentId = randomUUID();
                await rememberWorkspace(filePath);

                return restoreWorkspace(opened);
            })
    );
    mainWindow.webContents.ipc.handle(
        "workspace:read",
        (_event, table: string, offset: number) =>
            workspace.readTable(table, offset)
    );
    if (import.meta.env.QUASAR_DEV) {
        await mainWindow.loadURL(import.meta.env.QUASAR_APP_URL);
    } else {
        await mainWindow.loadFile("index.html");
    }

    if (!import.meta.env.QUASAR_DEV) {
        // Keep Developer Tools unavailable in production builds.
        mainWindow.webContents.on("devtools-opened", () => {
            mainWindow?.webContents.closeDevTools();
        });
    }
}

void app.whenReady().then(() => {
    registerQuasarRuntime();
    protocol.handle("nova-media", request => videoFiles.respond(request));

    if (platform === "darwin") {
        app.dock?.setIcon(resolveElectronAssetsPath("icons/nova.png"));
    }

    void createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            void createWindow();
        }
    });
});

app.on("window-all-closed", () => {
    if (quitRequested || platform !== "darwin") {
        app.quit();
    }
});
