import { randomUUID } from "node:crypto";
import {
    mkdir,
    readFile,
    writeFile,
    rename,
    rm,
    access
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
    BrowserWindow,
    app,
    dialog,
    nativeImage,
    screen,
    protocol,
    shell
} from "electron";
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
import {
    registerQuasarRuntime,
    resolveElectronAssetsPath
} from "#q-app/electron/main";
import { PNG_DATA_URL_PREFIX } from "../src/constants/image-data";
import { MAX_METADATA_FILES_PER_IMAGE } from "../src/constants/import-limits";
import { IPC_CHANNELS } from "../src/constants/ipc";
import { isDataImportConfiguration } from "../src/types/data-import";
import type { ImageInfo } from "../src/types/image";
import { standardImageFormat } from "../src/types/image-edit";
import type { ImageTransform } from "../src/types/image-edit";
import type { ImageSaveOptions } from "../src/types/image-export";
import type { ImageImportUpdate } from "../src/types/image-import";
import type {
    WorkspaceInfo,
    RestoredImageUpdate
} from "../src/types/workspace-document";
import { colorizePixels } from "../src/utils/color-scale";
import {
    classificationPolicyPath,
    loadClassificationPolicy
} from "./classification-policy";
import { DataImporter } from "./data-import";
import { decodeStandardImage } from "./electron-assets/standard-image";
import { videoFormat } from "./electron-assets/video-formats";
import { prepareImport, readMetadata } from "./image-import";
import { ImagePlugins } from "./image-plugins";
import {
    ImageSaver,
    rasterExportExtensions,
    enviExtensions
} from "./image-save";
import { transformImage } from "./image-transform";
import { saveNumericalExport } from "./numerical-export";
import { PluginActionDialogService } from "./plugin-action-dialog";
import { pluginDialogOptions } from "./plugin-dialogs";
import { PluginProductStore } from "./plugin-products";
import { pluginUIs } from "./plugin-ui";
import { ProcessingChains } from "./processing-chains";
import { createSplashScreen } from "./splash-screen";
import { videoFiles } from "./video-stream";
import { loadWindowState, saveWindowState } from "./window-state";
import { WorkspaceDatabase } from "./workspace-database";

// Keep installed preferences in the existing profile directory after branding changes.
if (
    app.getPath("userData") === path.join(app.getPath("appData"), app.getName())
) {
    app.setPath("userData", path.join(app.getPath("appData"), "Nova"));
}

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

// Streaming privilege lets Chromium media elements request byte ranges from local sources.
protocol.registerSchemesAsPrivileged([
    { scheme: "nova-plugin-ui", privileges: { standard: true, secure: true } },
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
            "Nova Imagery classification policy",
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
        ...(savedWindowState && {
            x: savedWindowState.x,
            y: savedWindowState.y
        }),
        show: false,
        frame: platform === "darwin",
        ...(platform === "darwin" && {
            titleBarStyle: "hidden" as const,
            trafficLightPosition: { x: 14, y: 11 }
        }),
        minWidth: 640,
        minHeight: 420,
        useContentSize: false,
        webPreferences: {
            contextIsolation: true,
            // https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/electron-preload-script
            preload: path.join(import.meta.dirname, "electron-preload.cjs")
        }
    });

    if (!app.commandLine.hasSwitch("no-splash")) {
        createSplashScreen(
            mainWindow,
            resolveElectronAssetsPath(),
            classificationPolicy.application
        );
    }

    /**
     * Supply the immutable classification policy before renderer content
     * appears.
     * @param event - Synchronous Electron event receiving the immutable
     * startup policy.
     */
    mainWindow.webContents.ipc.on(IPC_CHANNELS.classificationPolicy, event => {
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
     *
     * @returns The native window state exposed to the custom title bar.
     */
    const windowState = () => ({
        maximized: mainWindow.isMaximized(),
        fullscreen: mainWindow.isFullScreen()
    });

    /**
     * Notify the renderer after native maximization or full-screen changes.
     */
    const publishWindowState = () => {
        mainWindow.webContents.send(
            IPC_CHANNELS.windowStateChanged,
            windowState()
        );
    };

    mainWindow.on("maximize", publishWindowState);
    mainWindow.on("unmaximize", publishWindowState);
    mainWindow.on("enter-full-screen", publishWindowState);
    mainWindow.on("leave-full-screen", publishWindowState);
    /**
     * Read native maximization and full-screen state.
     * @returns Current native window state.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.windowState, windowState);
    /**
     * Minimize the application window.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.windowMinimize, () =>
        mainWindow.minimize()
    );
    /**
     * Toggle native maximization while preserving restorable bounds.
     * @returns Updated native window state.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.windowToggleMaximize, () => {
        if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
        } else {
            mainWindow.maximize();
        }

        return windowState();
    });
    /**
     * Request native close through the workspace save guard.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.windowClose, () =>
        mainWindow.close()
    );
    /**
     * Open Developer Tools only in development builds.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.windowDeveloperTools, () => {
        if (import.meta.env.QUASAR_DEV) {
            mainWindow.webContents.openDevTools();
        }
    });

    let helpWindow: BrowserWindow | undefined;

    /**
     * Open the bundled offline manual or focus its existing window.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.helpOpen, async () => {
        if (helpWindow && !helpWindow.isDestroyed()) {
            if (helpWindow.isMinimized()) {
                helpWindow.restore();
            }

            helpWindow.focus();
            return;
        }

        const manual = new BrowserWindow({
            title: "Nova Imagery User Manual",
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
        request =>
            mainWindow.webContents.send(IPC_CHANNELS.dataImportRequest, request)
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
    /**
     * Inspect or preview the pending import without resolving the import
     * dialog.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param id - Identifier of the pending request or operation.
     * @param options - Requested import, export, or preview options.
     * @param preview - Whether to calculate a bounded source preview.
     * @returns Source inspection or bounded preview data.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.dataImportInspect,
        (_event, id: string, options?: unknown, preview = false) =>
            dataImporter.inspect(id, options, preview)
    );
    /**
     * Resolve the pending importer with a validated interpretation or
     * cancellation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param id - Identifier of the pending request or operation.
     * @param config - Validated importer configuration, or null to cancel.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.dataImportAnswer,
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
            mainWindow.webContents.send(IPC_CHANNELS.workspaceFlush);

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
    /**
     * Ask the renderer to flush layout changes and confirm a workspace close.
     * @returns Whether the current workspace may be closed.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.workspaceConfirmClose,
        async () => {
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
        }
    );

    /**
     * Serialize document operations and keep the window open until queued
     * work has finished.
     *
     * @param action - Requested application or window action.
     * @returns Serialized document operations and keep the window open until
     * queued work has finished.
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
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param untitled - Whether the workspace has no saved destination yet.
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

    /**
     * Start a recoverable working document without asking for a filename.
     *
     * @returns Start a recoverable working document without asking for a
     * filename.
     */
    async function newUntitledWorkspace(): Promise<WorkspaceInfo> {
        const created = await workspace.createUntitled(recoveryPath);
        documentId = randomUUID();
        await rememberWorkspace(null, true);
        return restoreWorkspace(created);
    }

    /**
     * Assign a permanent filename on first save, then use that file for
     * subsequent saves.
     *
     * @returns Assign a permanent filename on first save, then use that file
     * for subsequent saves.
     */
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
                filters: [
                    { name: "Nova Imagery workspace", extensions: ["nova"] }
                ]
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
                "Choose a workspace file outside Nova Imagery's recovery location."
            );
        }
        const saved = { ...(await workspace.save(filePath)), documentId };
        mainWindow.webContents.send(IPC_CHANNELS.workspaceIdentity, saved);
        await rememberWorkspace(filePath);
        if (path.resolve(filePath) !== path.resolve(recoveryPath)) {
            await rm(recoveryPath, { force: true });
        }
        return saved;
    }

    /**
     * Protect populated untitled work before New, Open, Close, or application
     * exit.
     *
     * @returns Protect populated untitled work before New, Open, Close, or
     * application exit.
     */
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
     *
     * @param info - Info used by restore workspace.
     * @returns Loading placeholders for saved image windows before their
     * readers finish.
     */
    function restoreWorkspace(info: WorkspaceInfo): WorkspaceInfo {
        return {
            ...info,
            documentId,
            workspace: workspace.readWorkspace().map(saved => {
                return {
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
                        ...(saved.metadataFiles?.length && {
                            attachedMetadata: saved.metadataFiles.map(file => ({
                                path: file,
                                name: path.basename(file)
                            }))
                        })
                    }
                };
            })
        };
    }

    /**
     * Restore saved image references and stream loading results to the
     * renderer.
     * @returns Workspace image restoration result.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.workspaceLoadImages, () =>
        documentAction(async () => {
            const updates: RestoredImageUpdate[] = [];

            for (const saved of workspace.readWorkspace()) {
                let update;

                try {
                    let sourcePath;

                    if (isDataImportConfiguration(saved.sourceConfiguration)) {
                        sourcePath = await dataImporter.materialize(
                            saved.sourceConfiguration
                        );
                    } else {
                        sourcePath = saved.path;
                    }
                    const image = await imagePlugins.open(
                        sourcePath,
                        saved.pluginId,
                        saved.scaling,
                        saved.colorScale,
                        saved.rasterBand,
                        percent =>
                            mainWindow.webContents.send(
                                IPC_CHANNELS.imageLoadProgress,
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
                        IPC_CHANNELS.workspaceImageRestored,
                        update
                    );
                }
            }

            return updates;
        })
    );
    /**
     * Persist the current image layout under the expected workspace identity.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param windows - Serialized image-window layout to persist.
     * @param requestedId - Workspace identity expected by the renderer; stale
     * identities are rejected.
     * @returns Saved workspace identity and location.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.workspaceSave,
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
    /**
     * Choose a workspace destination and publish an atomic saved document.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param requestedId - Workspace identity expected by the renderer; stale
     * identities are rejected.
     * @returns Saved workspace information, or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.workspaceSaveFile,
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
    /**
     * Restore the last workspace when its saved reference is still usable.
     * @returns Restored workspace information when available.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.workspaceRestoreLast, () =>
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
    /**
     * Start an untitled workspace after completing the close guard.
     * @returns New workspace identity.
     */
    mainWindow.webContents.ipc.handle(IPC_CHANNELS.workspaceNew, () =>
        documentAction(async () => {
            if (await confirmWorkspaceReplacement()) {
                return newUntitledWorkspace();
            }
            return null;
        })
    );
    /**
     * Read installed plugin capabilities and discovery errors.
     * @returns Current plugin status.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imagePlugins,
        () => imagePlugins.status
    );
    /**
     * Validate and persist plugin settings, then reload plugin capabilities.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param values - Plugin settings or action values to validate.
     * @returns Updated plugin status.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginSaveSettings,
        (_event, values: unknown) => imagePlugins.saveSettings(values)
    );
    /**
     * Browse for the file or directory declared by a plugin settings field.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param key - Declared plugin settings field to browse.
     * @returns Selected local path, or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginBrowseSetting,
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
    /**
     * Open this profile’s plugin installation directory in the native file
     * manager.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginOpenDirectory,
        async () => {
            const directory = path.join(app.getPath("userData"), "plugins");
            await mkdir(directory, { recursive: true });
            const error = await shell.openPath(directory);
            if (error) {
                throw new Error(error);
            }
        }
    );
    let ribbonOperation:
        | { id: string; controller: AbortController }
        | undefined;
    const actionDialogs = new PluginActionDialogService(config =>
        mainWindow.webContents.send(IPC_CHANNELS.pluginConfigureAction, config)
    );
    /**
     * Finish the pending plugin configuration dialog with validated values or
     * cancellation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param values - Plugin settings or action values to validate.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginConfigureAnswer,
        (_event, values) => {
            if (values === null) {
                ribbonOperation?.controller.abort();
            }
            return actionDialogs.answer(values);
        }
    );
    /**
     * Execute an allowed command from the active plugin configuration UI.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param name - Allowed plugin UI command name.
     * @param values - Plugin settings or action values to validate.
     * @param payload - Command-specific plugin UI data.
     * @returns Plugin-owned command response.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginConfigureCommand,
        (_event, name, values, payload) =>
            actionDialogs.command(name, values, payload)
    );
    /**
     * Calculate configuration readiness and an optional bounded preview.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param values - Plugin settings or action values to validate.
     * @param render - Whether to calculate preview pixels as well as
     * readiness.
     * @returns Preview, summary, and readiness information.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginConfigurePreview,
        (_event, values, render) => actionDialogs.preview(values, render)
    );
    /**
     * Cancel the matching in-flight plugin operation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param id - Identifier of the pending request or operation.
     * @returns Whether a matching operation was cancelled.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginCancelRibbonAction,
        (_event, id: string) => {
            if (!ribbonOperation || ribbonOperation.id !== id) {
                return false;
            }
            ribbonOperation.controller.abort();
            return true;
        }
    );
    /**
     * Invoke a plugin action against the captured active image context.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param actionId - Declared ribbon action identifier.
     * @param activeImage - Captured active-image context for this invocation.
     * @param operationId - Renderer-generated operation identifier used for
     * progress and cancellation.
     * @returns Plugin action result after any produced images are opened.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.pluginRibbonAction,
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
                        IPC_CHANNELS.pluginActionProgress,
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
                const uiUrls: string[] = [];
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
                                configure: async (config, preview, command) => {
                                    let uiUrl;

                                    if (config.ui) {
                                        uiUrl = pluginUIs.create(
                                            await imagePlugins.readUI(
                                                pluginId,
                                                config.ui.entry
                                            )
                                        );
                                    } else {
                                        uiUrl = undefined;
                                    }
                                    if (uiUrl) {
                                        uiUrls.push(uiUrl);
                                    }
                                    return actionDialogs.configure(
                                        {
                                            ...config,
                                            ...(uiUrl && { uiUrl })
                                        },
                                        preview,
                                        controller.signal,
                                        command
                                    );
                                }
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
                                    if (result.canceled) {
                                        return null;
                                    }
                                    return result.filePaths[0] ?? null;
                                },
                                async save(options) {
                                    const result = await dialog.showSaveDialog(
                                        mainWindow,
                                        {
                                            ...pluginDialogOptions(options)
                                        }
                                    );
                                    if (result.canceled) {
                                        return null;
                                    }
                                    return result.filePath ?? null;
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
                        for (const url of uiUrls) {
                            pluginUIs.release(url);
                        }
                        actionDialogs.answer(null);
                        ribbonOperation = undefined;
                    }
                }
            })
    );
    /**
     * Open the selected source measurement without changing the original
     * product.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param band - Optional one-based source band or channel selection.
     * @returns Image information for the selected band.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageBand,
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
    /**
     * Analyze a source-pixel polygon in the selected representation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param polygon - Polygon vertices in original source-pixel edge
     * coordinates.
     * @param scaling - Requested numerical representation of source samples.
     * @param band - Optional one-based source band or channel selection.
     * @returns Region percentiles and related numerical results.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageRegion,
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
    /**
     * Read the selected source’s original metadata without rendering an image.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param band - Optional one-based source band or channel selection.
     * @returns Raw metadata format and document text.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageRawMetadata,
        (_event, filePath: string, pluginId: string, band?: number) =>
            documentAction(() =>
                imagePlugins.rawMetadata(filePath, pluginId, band)
            )
    );
    /**
     * Read one original source pixel in the selected numerical representation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param row - Zero-based source row index.
     * @param column - Zero-based source column index.
     * @param scaling - Requested numerical representation of source samples.
     * @param band - Optional one-based source band or channel selection.
     * @returns Pixel value and quantity information.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imagePixel,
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
    /**
     * Export full-resolution scalar values with progress and cancellation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param source - Original source path for the numerical export.
     * @param options - Requested import, export, or preview options.
     * @returns Numerical export result or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageExportNumerical,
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
                            if (result.canceled) {
                                return null;
                            }
                            return result.filePath ?? null;
                        },
                        target =>
                            imagePlugins.exportNumerical(
                                source,
                                target,
                                { ...options, compressed },
                                operation.signal,
                                percent =>
                                    mainWindow?.webContents.send(
                                        IPC_CHANNELS.imageNumericalExportProgress,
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
    /**
     * Cancel the current numerical export before publishing its destination.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageCancelNumericalExport,
        () => {
            numericalExport?.abort();
        }
    );

    const imageSaver = new ImageSaver();

    /**
     * Choose an export destination and write the selected image
     * representation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param options - Requested import, export, or preview options.
     * @returns Image export result or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageSave,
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

                            let nativeExtensions: string[];

                            if (
                                ["sidd", "sicd", "nitf", "ntf"].includes(
                                    extension
                                )
                            ) {
                                nativeExtensions = [
                                    ...new Set([extension, "nitf", "ntf"])
                                ];
                            } else {
                                if (pairedSource) {
                                    nativeExtensions = [];
                                } else {
                                    nativeExtensions = [extension];
                                }
                            }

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

                            if (result.canceled) {
                                return null;
                            }
                            return result.filePath ?? null;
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
                            let raster;

                            if (vector && options.svgRaster) {
                                raster = nativeImage.createFromDataURL(
                                    options.svgRaster
                                );
                            } else {
                                if (
                                    standard &&
                                    standardImageFormat(source) &&
                                    !vector
                                ) {
                                    raster = await decodeStandardImage(source);
                                } else {
                                    if (standard) {
                                        raster =
                                            nativeImage.createFromPath(source);
                                    } else {
                                        raster = undefined;
                                    }
                                }
                            }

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
    /**
     * Decode the original image for a full-resolution editing session.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @returns Source image pixels and dimensions.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageEditorSource,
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
    /**
     * Publish edited PNG pixels as an image product.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param png - Edited image encoded as a PNG data URL.
     * @returns Image information for the edited product.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageEdit,
        (_event, filePath: string, png: string) =>
            documentAction(async () => {
                if (!workspace.current) {
                    throw new Error("Open a workspace before editing images.");
                }
                if (
                    (!standardImageFormat(filePath) &&
                        !videoFormat(filePath)) ||
                    typeof png !== "string" ||
                    !png.startsWith(PNG_DATA_URL_PREFIX) ||
                    png.length > 360_000_000
                ) {
                    throw new Error("Invalid edited image.");
                }
                const bytes = Buffer.from(
                    png.slice(PNG_DATA_URL_PREFIX.length),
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
    /**
     * Apply rotation, reflection, or resize to the selected image.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param operation - Requested rotation, reflection, or resize operation.
     * @param width - Requested output width in pixels.
     * @param height - Requested output height in pixels.
     * @returns Image information for the transformed product.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageTransform,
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
    /**
     * Create a cropped product from validated source-pixel bounds.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param selection - Crop bounds in original source-pixel coordinates.
     * @param band - Optional one-based source band or channel selection.
     * @returns Image information for the cropped product.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageCrop,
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
    /**
     * Render source samples with the requested clipping interval and palette.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param scale - Source-unit clipping limits and ordered RGB palette.
     * @param scaling - Requested numerical representation of source samples.
     * @param band - Optional one-based source band or channel selection.
     * @returns Updated image preview and source information.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageColorScale,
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
    /**
     * Render the selected source band in another numerical representation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param scaling - Requested numerical representation of source samples.
     * @param colorScale - Optional source clipping limits and RGB palette.
     * @param band - Optional one-based source band or channel selection.
     * @returns Updated image preview and quantity information.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageScaling,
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
    /**
     * Read a horizontal or vertical line from the original source samples.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param filePath - Local image or workspace path selected for this
     * operation.
     * @param pluginId - Identifier of the installed plugin owning this
     * operation.
     * @param orientation - Horizontal row or vertical column slice.
     * @param index - Zero-based original source row or column.
     * @param scaling - Requested numerical representation of source samples.
     * @param band - Optional one-based source band or channel selection.
     * @returns Slice positions, quantities, and numerical values.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageSlice,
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
    /**
     * Attach selected JSON documents and resolve their compatible source
     * metadata.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param imagePath - Original image receiving attached metadata.
     * @param context - Source dimensions and metadata used to associate
     * attachments.
     * @returns Metadata attachment result or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageAttachMetadata,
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

                if (result.filePaths.length > MAX_METADATA_FILES_PER_IMAGE) {
                    throw new Error(
                        `Attach at most ${MAX_METADATA_FILES_PER_IMAGE} metadata files per image.`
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
    /**
     * Import selected local paths into the current workspace.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param paths - Selected local product, archive, or metadata paths.
     * @returns Imported image information and any readable failures.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageImport,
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

                let selected;

                if (paths === undefined) {
                    selected = await dialog.showOpenDialog(mainWindow, {
                        title: "Add images or ZIP",
                        filters: [
                            {
                                name: "Images, ZIP and metadata",
                                extensions:
                                    filenamePrefixes.length || filenames.length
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
                    });
                } else {
                    selected = {
                        canceled: false,
                        filePaths: typeof paths === "string" ? [paths] : paths
                    };
                }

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
                 *
                 * @param update - Callback applying the filtered choices or
                 * updated state.
                 */
                const send = (update: ImageImportUpdate) => {
                    updates.push(update);

                    if (!mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send(
                            IPC_CHANNELS.imageImportUpdate,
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
                                    IPC_CHANNELS.imageLoadProgress,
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
                        let error;

                        if (cause instanceof Error) {
                            error = cause.message;
                        } else {
                            error = String(cause);
                        }

                        batch.errors.push(`${loading.name}: ${error}`);
                        send({ key, status: "error", error });
                    }
                }

                return { errors: batch.errors, updates };
            })
    );
    /**
     * Choose or open image files and preserve a usable workspace on
     * cancellation.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param droppedPath - Optional path supplied by drag and drop instead of
     * a file dialog.
     * @returns Opened image information or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.imageOpen,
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

                let result;

                if (droppedPath === undefined) {
                    result = await dialog.showOpenDialog(mainWindow, {
                        title: "Open image",
                        filters: imagePlugins.filters,
                        properties: ["openFile"]
                    });
                } else {
                    result = { canceled: false, filePaths: [droppedPath] };
                }
                const filePath = result.filePaths[0];

                if (result.canceled || !filePath) {
                    return null;
                }

                mainWindow.webContents.send(IPC_CHANNELS.imageLoading, {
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
                            IPC_CHANNELS.imageLoadProgress,
                            filePath,
                            percent
                        )
                );
            })
    );
    /**
     * Choose or open a workspace after the current document’s close guard.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param droppedPath - Optional path supplied by drag and drop instead of
     * a file dialog.
     * @returns Opened workspace information or cancellation.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.workspaceOpen,
        (_event, droppedPath?: string) =>
            documentAction(async () => {
                let result;

                if (droppedPath === undefined) {
                    result = await dialog.showOpenDialog(mainWindow, {
                        title: "Open workspace",
                        filters: [
                            {
                                name: "Nova Imagery workspace",
                                extensions: ["nova"]
                            }
                        ],
                        properties: ["openFile"]
                    });
                } else {
                    result = { canceled: false, filePaths: [droppedPath] };
                }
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
    /**
     * Read one bounded page from an allowed workspace data table.
     * @param _event - Electron invocation event from this window’s renderer.
     * @param table - Allowed workspace data table name.
     * @param offset - Zero-based row offset for the requested table page.
     * @returns Rows from the selected workspace table.
     */
    mainWindow.webContents.ipc.handle(
        IPC_CHANNELS.workspaceRead,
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
    protocol.handle("nova-plugin-ui", request => pluginUIs.respond(request));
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
