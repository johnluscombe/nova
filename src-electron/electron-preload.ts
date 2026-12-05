import type { PluginActionDialog, PluginActionValues } from "@nova/plugin-sdk";
import type { WorkspaceInfo } from "../src/types/workspace-document";
import type { PluginActionProgress } from "@nova/plugin-sdk";
import type { RibbonActionImage } from "@nova/plugin-sdk";
import type { ImageImportUpdate } from "../src/types/image-import";
import type { HelpAPI } from "../src/types/help";
import type { RestoredImageUpdate } from "../src/types/workspace-document";
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { quasarRuntime } from "#q-app/electron/preload";
import type { SavedImageWindow } from "../src/types/workspace";
import type { ImageAPI, ImageInfo } from "../src/types/image";
import type {
    WindowControlsAPI,
    WindowState
} from "../src/types/window-controls";

/**
 * Can be used in the renderer process through `window.quasarRuntime`
 */
let activeRibbonOperation: string | null = null;

contextBridge.exposeInMainWorld("quasarRuntime", quasarRuntime);

// contextBridge exposes a frozen copy; no renderer policy write channel exists.
contextBridge.exposeInMainWorld(
    "classificationPolicy",
    ipcRenderer.sendSync("classification:policy")
);

contextBridge.exposeInMainWorld("help", {
    open: () => ipcRenderer.invoke("help:open")
} satisfies HelpAPI);

contextBridge.exposeInMainWorld("images", {
    onDataImportRequest: callback => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            request: import("../src/types/data-import").DataImportRequest
        ) => callback(request);
        ipcRenderer.on("data-import:request", listener);
        return () =>
            ipcRenderer.removeListener("data-import:request", listener);
    },
    inspectDataImport: (id, options, preview) =>
        ipcRenderer.invoke("data-import:inspect", id, options, preview),
    answerDataImport: (id, config) =>
        ipcRenderer.invoke("data-import:answer", id, config),
    rawMetadata: (filePath, pluginId, band) =>
        ipcRenderer.invoke("image:raw-metadata", filePath, pluginId, band),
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
        ipcRenderer.on("image:load-progress", listener);
        return () =>
            ipcRenderer.removeListener("image:load-progress", listener);
    },
    selectBand: (filePath, pluginId, band) =>
        ipcRenderer.invoke("image:band", filePath, pluginId, band),
    colorScale: (filePath, pluginId, scale, scaling, band) =>
        ipcRenderer.invoke(
            "image:color-scale",
            filePath,
            pluginId,
            scale,
            scaling,
            band
        ),
    cancelNumericalExport: () =>
        ipcRenderer.invoke("image:cancel-numerical-export"),
    exportNumerical: async (filePath, options, onProgress) => {
        const progress = (
            _event: Electron.IpcRendererEvent,
            percent: number
        ) => {
            if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
                onProgress?.(percent);
            }
        };
        ipcRenderer.on("image:numerical-export-progress", progress);
        try {
            return await ipcRenderer.invoke(
                "image:export-numerical",
                filePath,
                options
            );
        } finally {
            ipcRenderer.removeListener(
                "image:numerical-export-progress",
                progress
            );
        }
    },
    save: (filePath, options) =>
        ipcRenderer.invoke("image:save", filePath, options),
    region: (filePath, pluginId, polygon, scaling, band) =>
        ipcRenderer.invoke(
            "image:region",
            filePath,
            pluginId,
            polygon,
            scaling,
            band
        ),
    attachMetadata: (imagePath, context) =>
        ipcRenderer.invoke("image:attach-metadata", imagePath, context),
    importFiles: async (onUpdate, paths) => {
        const seen = new Set<string>();

        /**
         * Deliver each progress state once while reconciling IPC events
         * with the final invocation result.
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
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            update: ImageImportUpdate
        ) => deliver(update);

        ipcRenderer.on("image:import-update", listener);

        try {
            const result = await ipcRenderer.invoke("image:import", paths);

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
            ipcRenderer.removeListener("image:import-update", listener);
        }
    },
    pixel: (filePath, pluginId, row, column, scaling, band) =>
        ipcRenderer.invoke(
            "image:pixel",
            filePath,
            pluginId,
            row,
            column,
            scaling,
            band
        ),
    pathForFile: (file: File) => webUtils.getPathForFile(file),
    edit: (filePath, png) => ipcRenderer.invoke("image:edit", filePath, png),
    editorSource: filePath =>
        ipcRenderer.invoke("image:editor-source", filePath),
    transform: (filePath, operation, width, height) =>
        ipcRenderer.invoke(
            "image:transform",
            filePath,
            operation,
            width,
            height
        ),
    crop: (filePath, pluginId, selection, band) =>
        ipcRenderer.invoke("image:crop", filePath, pluginId, selection, band),
    rescale: (filePath, pluginId, scaling, colorScale, band) =>
        ipcRenderer.invoke(
            "image:scaling",
            filePath,
            pluginId,
            scaling,
            colorScale,
            band
        ),
    slice: (filePath, pluginId, orientation, index, scaling, band) =>
        ipcRenderer.invoke(
            "image:slice",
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
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            image: ImageInfo
        ) => onLoading?.(image);

        ipcRenderer.on("image:loading", listener);

        try {
            return await ipcRenderer.invoke("image:open", filePath);
        } finally {
            ipcRenderer.removeListener("image:loading", listener);
        }
    },
    plugins: () => ipcRenderer.invoke("image:plugins"),
    savePluginSettings: values =>
        ipcRenderer.invoke("plugin:save-settings", values),
    browsePluginSetting: (pluginId, key) =>
        ipcRenderer.invoke("plugin:browse-setting", pluginId, key),
    openPluginsDirectory: () => ipcRenderer.invoke("plugin:open-directory"),
    cancelRibbonAction: () =>
        ipcRenderer.invoke(
            "plugin:cancel-ribbon-action",
            activeRibbonOperation
        ),
    previewActionConfiguration: (values, render) =>
        ipcRenderer.invoke("plugin:configure-preview", values, render),
    executeRibbonAction: async (
        pluginId: string,
        actionId: string,
        activeImage?: RibbonActionImage | null,
        onProgress?: (progress: PluginActionProgress) => void,
        configure?: (
            dialog: PluginActionDialog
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
            config: PluginActionDialog
        ) => {
            try {
                const values = configure ? await configure(config) : null;
                await ipcRenderer.invoke("plugin:configure-answer", values);
            } catch {
                await ipcRenderer.invoke("plugin:configure-answer", null);
            }
        };
        ipcRenderer.on("plugin:configure-action", configureListener);
        ipcRenderer.on("plugin:action-progress", listener);
        try {
            return await ipcRenderer.invoke(
                "plugin:ribbon-action",
                pluginId,
                actionId,
                activeImage,
                id
            );
        } finally {
            ipcRenderer.removeListener(
                "plugin:configure-action",
                configureListener
            );
            ipcRenderer.removeListener("plugin:action-progress", listener);
            if (activeRibbonOperation === id) {
                activeRibbonOperation = null;
            }
        }
    }
} satisfies ImageAPI);

contextBridge.exposeInMainWorld("windowControls", {
    platform: process.platform,
    openDeveloperTools: () => ipcRenderer.invoke("window:developer-tools"),
    getState: () => ipcRenderer.invoke("window:state"),
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggle-maximize"),
    close: () => ipcRenderer.invoke("window:close"),
    onStateChanged: (callback: (state: WindowState) => void) => {
        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            state: WindowState
        ) => callback(state);

        ipcRenderer.on("window:state-changed", listener);

        return () =>
            ipcRenderer.removeListener("window:state-changed", listener);
    }
} satisfies WindowControlsAPI);

contextBridge.exposeInMainWorld("workspace", {
    loadImages: async (onRestored: (update: RestoredImageUpdate) => void) => {
        const seen = new Set<number>();

        /**
         * Deliver each progress state once while reconciling IPC events
         * with the final invocation result.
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
         */
        const listener = (
            _event: Electron.IpcRendererEvent,
            update: RestoredImageUpdate
        ) => deliver(update);

        ipcRenderer.on("workspace:image-restored", listener);

        try {
            const updates = await ipcRenderer.invoke("workspace:load-images");

            for (const update of updates ?? []) {
                deliver(update);
            }
        } finally {
            ipcRenderer.removeListener("workspace:image-restored", listener);
        }
    },
    restoreLast: () => ipcRenderer.invoke("workspace:restore-last"),
    saveWorkspace: (
        path: string | null,
        windows: SavedImageWindow[],
        documentId?: string
    ) => ipcRenderer.invoke("workspace:save", path, windows, documentId),
    save: (documentId?: string) =>
        ipcRenderer.invoke("workspace:save-file", documentId),
    onIdentityChanged: (callback: (info: WorkspaceInfo) => void) => {
        const listener = (_event: unknown, info: WorkspaceInfo) =>
            callback(info);
        ipcRenderer.on("workspace:identity", listener);
        return () => ipcRenderer.removeListener("workspace:identity", listener);
    },
    onFlushRequested: (callback: () => void) => {
        /**
         * Forward an IPC event payload to the renderer callback registered
         * for this operation.
         */
        const listener = () => callback();

        ipcRenderer.on("workspace:flush", listener);

        return () => ipcRenderer.removeListener("workspace:flush", listener);
    },
    confirmClose: () => ipcRenderer.invoke("workspace:confirm-close"),
    create: () => ipcRenderer.invoke("workspace:new"),
    open: (filePath?: string) => ipcRenderer.invoke("workspace:open", filePath),
    readTable: (table: string, offset: number) =>
        ipcRenderer.invoke("workspace:read", table, offset)
});
