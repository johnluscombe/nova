import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { PluginActionValues } from "@nova/plugin-sdk";
import type { PluginActionProgress } from "@nova/plugin-sdk";
import type { RibbonActionImage } from "@nova/plugin-sdk";
import { quasarRuntime } from "#q-app/electron/preload";
import { IPC_CHANNELS } from "../src/constants/ipc";
import type { HelpAPI } from "../src/types/help";
import type { ImageAPI, ImageInfo } from "../src/types/image";
import type { ImageImportUpdate } from "../src/types/image-import";
import type { HostedActionDialog } from "../src/types/plugin-ui";
import type {
    WindowControlsAPI,
    WindowState
} from "../src/types/window-controls";
import type { SavedImageWindow } from "../src/types/workspace";
import type { WorkspaceInfo } from "../src/types/workspace-document";
import type { RestoredImageUpdate } from "../src/types/workspace-document";

/**
 * Can be used in the renderer process through `window.quasarRuntime`
 */
let activeRibbonOperation: string | null = null;

contextBridge.exposeInMainWorld("quasarRuntime", quasarRuntime);

// contextBridge exposes a frozen copy; no renderer policy write channel exists.
contextBridge.exposeInMainWorld(
    "classificationPolicy",
    ipcRenderer.sendSync(IPC_CHANNELS.classificationPolicy)
);

contextBridge.exposeInMainWorld("help", {
    open: () => ipcRenderer.invoke(IPC_CHANNELS.helpOpen)
} satisfies HelpAPI);

contextBridge.exposeInMainWorld("images", {
    onDataImportRequest: callback => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            request: import("../src/types/data-import").DataImportRequest
        ) => callback(request);

        ipcRenderer.on(IPC_CHANNELS.dataImportRequest, listener);
        return () =>
            ipcRenderer.removeListener(
                IPC_CHANNELS.dataImportRequest,
                listener
            );
    },
    inspectDataImport: (id, options, preview) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.dataImportInspect,
            id,
            options,
            preview
        ),
    answerDataImport: (id, config) =>
        ipcRenderer.invoke(IPC_CHANNELS.dataImportAnswer, id, config),
    rawMetadata: (filePath, pluginId, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageRawMetadata,
            filePath,
            pluginId,
            band
        ),
    onLoadProgress: callback => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            filePath: string,
            percent: number
        ) => {
            if (
                typeof filePath === "string" &&
                Number.isFinite(percent) &&
                percent >= 0 &&
                percent <= 100
            ) {
                callback(filePath, percent);
            }
        };

        ipcRenderer.on(IPC_CHANNELS.imageLoadProgress, listener);
        return () =>
            ipcRenderer.removeListener(
                IPC_CHANNELS.imageLoadProgress,
                listener
            );
    },
    selectBand: (filePath, pluginId, band) =>
        ipcRenderer.invoke(IPC_CHANNELS.imageBand, filePath, pluginId, band),
    colorScale: (filePath, pluginId, scale, scaling, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageColorScale,
            filePath,
            pluginId,
            scale,
            scaling,
            band
        ),
    cancelNumericalExport: () =>
        ipcRenderer.invoke(IPC_CHANNELS.imageCancelNumericalExport),
    exportNumerical: async (filePath, options, onProgress) => {
        const progress = (
            _event: Electron.IpcRendererEvent,
            percent: number
        ) => {
            if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
                onProgress?.(percent);
            }
        };

        ipcRenderer.on(IPC_CHANNELS.imageNumericalExportProgress, progress);
        try {
            return await ipcRenderer.invoke(
                IPC_CHANNELS.imageExportNumerical,
                filePath,
                options
            );
        } finally {
            ipcRenderer.removeListener(
                IPC_CHANNELS.imageNumericalExportProgress,
                progress
            );
        }
    },
    save: (filePath, options) =>
        ipcRenderer.invoke(IPC_CHANNELS.imageSave, filePath, options),
    region: (filePath, pluginId, polygon, scaling, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageRegion,
            filePath,
            pluginId,
            polygon,
            scaling,
            band
        ),
    attachMetadata: (imagePath, context) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageAttachMetadata,
            imagePath,
            context
        ),
    importFiles: async (onUpdate, paths) => {
        const seen = new Set<string>();

        /**
         * Deliver each progress state once while reconciling IPC events
         * with the final invocation result.
         *
         * @param update - Callback applying the filtered choices or updated
         * state.
         */
        const deliver = (update: ImageImportUpdate) => {
            const key = `${update.key}:${update.status}`;

            if (seen.has(key)) {
                return;
            }

            seen.add(key);

            onUpdate(update);
        };

        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         *
         * @param _event - Electron invocation event supplied by the trusted
         * renderer bridge.
         * @param update - Callback applying the filtered choices or updated
         * state.
         * @returns Forward an IPC event payload to the renderer callback
         * registered for this operation.
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            update: ImageImportUpdate
        ) => deliver(update);

        ipcRenderer.on(IPC_CHANNELS.imageImportUpdate, listener);

        try {
            const result = await ipcRenderer.invoke(
                IPC_CHANNELS.imageImport,
                paths
            );

            // The invoke reply and progress events can arrive on separate queues.
            // Reconcile final results before removing the progress listener.
            for (const update of result.updates ?? []) {
                if (
                    update.status === "loading" &&
                    (seen.has(`${update.key}:ready`) ||
                        seen.has(`${update.key}:error`))
                ) {
                    continue;
                }

                deliver(update);
            }

            return { errors: result.errors };
        } finally {
            ipcRenderer.removeListener(
                IPC_CHANNELS.imageImportUpdate,
                listener
            );
        }
    },
    pixel: (filePath, pluginId, row, column, scaling, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imagePixel,
            filePath,
            pluginId,
            row,
            column,
            scaling,
            band
        ),
    pathForFile: (file: File) => webUtils.getPathForFile(file),
    edit: (filePath, png) =>
        ipcRenderer.invoke(IPC_CHANNELS.imageEdit, filePath, png),
    editorSource: filePath =>
        ipcRenderer.invoke(IPC_CHANNELS.imageEditorSource, filePath),
    transform: (filePath, operation, width, height) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageTransform,
            filePath,
            operation,
            width,
            height
        ),
    crop: (filePath, pluginId, selection, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageCrop,
            filePath,
            pluginId,
            selection,
            band
        ),
    rescale: (filePath, pluginId, scaling, colorScale, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageScaling,
            filePath,
            pluginId,
            scaling,
            colorScale,
            band
        ),
    slice: (filePath, pluginId, orientation, index, scaling, band) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.imageSlice,
            filePath,
            pluginId,
            orientation,
            index,
            scaling,
            band
        ),
    open: async (onLoading?: (image: ImageInfo) => void, filePath?: string) => {
        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         *
         * @param _event - Electron invocation event supplied by the trusted
         * renderer bridge.
         * @param image - Source image information and its current viewing
         * state.
         * @returns Forward an IPC event payload to the renderer callback
         * registered for this operation.
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            image: ImageInfo
        ) => onLoading?.(image);

        ipcRenderer.on(IPC_CHANNELS.imageLoading, listener);

        try {
            return await ipcRenderer.invoke(IPC_CHANNELS.imageOpen, filePath);
        } finally {
            ipcRenderer.removeListener(IPC_CHANNELS.imageLoading, listener);
        }
    },
    plugins: () => ipcRenderer.invoke(IPC_CHANNELS.imagePlugins),
    savePluginSettings: values =>
        ipcRenderer.invoke(IPC_CHANNELS.pluginSaveSettings, values),
    browsePluginSetting: (pluginId, key) =>
        ipcRenderer.invoke(IPC_CHANNELS.pluginBrowseSetting, pluginId, key),
    openPluginsDirectory: () =>
        ipcRenderer.invoke(IPC_CHANNELS.pluginOpenDirectory),
    cancelRibbonAction: () =>
        ipcRenderer.invoke(
            IPC_CHANNELS.pluginCancelRibbonAction,
            activeRibbonOperation
        ),
    commandActionConfiguration: (name, values, payload) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.pluginConfigureCommand,
            name,
            values,
            payload
        ),
    previewActionConfiguration: (values, render) =>
        ipcRenderer.invoke(IPC_CHANNELS.pluginConfigurePreview, values, render),
    executeRibbonAction: async (
        pluginId: string,
        actionId: string,
        activeImage?: RibbonActionImage | null,
        onProgress?: (progress: PluginActionProgress) => void,
        configure?: (
            dialog: HostedActionDialog
        ) => Promise<PluginActionValues | null>
    ) => {
        const id = globalThis.crypto.randomUUID();
        activeRibbonOperation = id;

        const listener = (
            _event: Electron.IpcRendererEvent,
            operationId: string,
            progress: PluginActionProgress
        ) => {
            if (
                operationId === id &&
                Number.isFinite(progress?.percent) &&
                typeof progress.message === "string"
            ) {
                onProgress?.(progress);
            }
        };

        const configureListener = async (
            _event: Electron.IpcRendererEvent,
            config: HostedActionDialog
        ) => {
            try {
                const values = configure ? await configure(config) : null;
                await ipcRenderer.invoke(
                    IPC_CHANNELS.pluginConfigureAnswer,
                    values
                );
            } catch {
                await ipcRenderer.invoke(
                    IPC_CHANNELS.pluginConfigureAnswer,
                    null
                );
            }
        };

        ipcRenderer.on(IPC_CHANNELS.pluginConfigureAction, configureListener);
        ipcRenderer.on(IPC_CHANNELS.pluginActionProgress, listener);
        try {
            return await ipcRenderer.invoke(
                IPC_CHANNELS.pluginRibbonAction,
                pluginId,
                actionId,
                activeImage,
                id
            );
        } finally {
            ipcRenderer.removeListener(
                IPC_CHANNELS.pluginConfigureAction,
                configureListener
            );
            ipcRenderer.removeListener(
                IPC_CHANNELS.pluginActionProgress,
                listener
            );
            if (activeRibbonOperation === id) {
                activeRibbonOperation = null;
            }
        }
    }
} satisfies ImageAPI);

contextBridge.exposeInMainWorld("windowControls", {
    platform: process.platform,
    openDeveloperTools: () =>
        ipcRenderer.invoke(IPC_CHANNELS.windowDeveloperTools),
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.windowState),
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.windowMinimize),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.windowToggleMaximize),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.windowClose),
    onStateChanged: (callback: (state: WindowState) => void) => {
        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         *
         * @param _event - Electron invocation event supplied by the trusted
         * renderer bridge.
         * @param state - Current or persisted state being validated or
         * applied.
         * @returns Forward an IPC event payload to the renderer callback
         * registered for this operation.
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            state: WindowState
        ) => callback(state);

        ipcRenderer.on(IPC_CHANNELS.windowStateChanged, listener);

        return () =>
            ipcRenderer.removeListener(
                IPC_CHANNELS.windowStateChanged,
                listener
            );
    }
} satisfies WindowControlsAPI);

contextBridge.exposeInMainWorld("workspace", {
    loadImages: async (onRestored: (update: RestoredImageUpdate) => void) => {
        const seen = new Set<number>();

        /**
         * Deliver each progress state once while reconciling IPC events
         * with the final invocation result.
         *
         * @param update - Callback applying the filtered choices or updated
         * state.
         */
        const deliver = (update: RestoredImageUpdate) => {
            if (seen.has(update.id)) {
                return;
            }

            seen.add(update.id);

            onRestored(update);
        };

        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         *
         * @param _event - Electron invocation event supplied by the trusted
         * renderer bridge.
         * @param update - Callback applying the filtered choices or updated
         * state.
         * @returns Forward an IPC event payload to the renderer callback
         * registered for this operation.
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            update: RestoredImageUpdate
        ) => deliver(update);

        ipcRenderer.on(IPC_CHANNELS.workspaceImageRestored, listener);

        try {
            const updates = await ipcRenderer.invoke(
                IPC_CHANNELS.workspaceLoadImages
            );

            for (const update of updates ?? []) {
                deliver(update);
            }
        } finally {
            ipcRenderer.removeListener(
                IPC_CHANNELS.workspaceImageRestored,
                listener
            );
        }
    },
    restoreLast: () => ipcRenderer.invoke(IPC_CHANNELS.workspaceRestoreLast),
    saveWorkspace: (
        path: string | null,
        windows: SavedImageWindow[],
        documentId?: string
    ) =>
        ipcRenderer.invoke(
            IPC_CHANNELS.workspaceSave,
            path,
            windows,
            documentId
        ),
    save: (documentId?: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.workspaceSaveFile, documentId),
    onIdentityChanged: (callback: (info: WorkspaceInfo) => void) => {
        const listener = (_event: unknown, info: WorkspaceInfo) =>
            callback(info);

        ipcRenderer.on(IPC_CHANNELS.workspaceIdentity, listener);
        return () =>
            ipcRenderer.removeListener(
                IPC_CHANNELS.workspaceIdentity,
                listener
            );
    },
    onFlushRequested: (callback: () => void) => {
        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         *
         * @returns Forward an IPC event payload to the renderer callback
         * registered for this operation.
         */
        const listener = () => callback();

        ipcRenderer.on(IPC_CHANNELS.workspaceFlush, listener);

        return () =>
            ipcRenderer.removeListener(IPC_CHANNELS.workspaceFlush, listener);
    },
    confirmClose: () => ipcRenderer.invoke(IPC_CHANNELS.workspaceConfirmClose),
    create: () => ipcRenderer.invoke(IPC_CHANNELS.workspaceNew),
    open: (filePath?: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.workspaceOpen, filePath),
    readTable: (table: string, offset: number) =>
        ipcRenderer.invoke(IPC_CHANNELS.workspaceRead, table, offset)
});
