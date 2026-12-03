import type { ImageInfo } from "./image";
import type { RestoredImageWindow, SavedImageWindow } from "./workspace";

/**
 * Active workspace identity and optional restored window placeholders from its
 * SQLite workspace.
 */
export interface WorkspaceInfo {
    name: string;

    /** Native SQLite file path; null when no persistent path is available. */
    path: string | null;

    tables: string[];

    /** Saved windows enriched for incremental image restoration. */
    workspace?: RestoredImageWindow[];
}

/**
 * A page of workspace table data with ordered column names and an indication of
 * remaining rows.
 */
export interface WorkspaceRows {
    columns: string[];

    rows: Record<string, string | number | null>[];

    hasMore: boolean;
}

/**
 * Asynchronous restoration result associated with an existing saved window
 * identifier.
 */
export interface RestoredImageUpdate {
    id: number;

    image?: ImageInfo;

    error?: string;
}

/**
 * Renderer-facing SQLite workspace lifecycle and persistence bridge exposed by
 * Electron preload.
 */
export interface WorkspaceAPI {
    /**
     * Read saved image references and deliver each restored image or
     * failure through the callback.
     */
    loadImages(
        onRestored: (update: RestoredImageUpdate) => void
    ): Promise<void>;

    /**
     * Restore the last remembered workspace when its file remains
     * available.
     */
    restoreLast(): Promise<WorkspaceInfo | null>;

    /**
     * Persist validated image window state to the named workspace file.
     */
    saveWorkspace(path: string, windows: SavedImageWindow[]): Promise<void>;

    /**
     * Subscribe to native close requests that require a workspace save;
     * return an unsubscribe function.
     */
    onFlushRequested(callback: () => void): () => void;

    /**
     * Acknowledge that renderer persistence is complete so the native
     * close can proceed.
     */
    confirmClose(): Promise<void>;

    /**
     * Choose a destination and create a workspace, returning null if the
     * picker is canceled.
     */
    create(): Promise<WorkspaceInfo | null>;

    /**
     * Open a supplied workspace path or ask the user to choose a file.
     */
    open(filePath?: string): Promise<WorkspaceInfo | null>;

    /**
     * Fetch one page of a declared workspace table at a zero-based row
     * offset.
     */
    readTable(table: string, offset: number): Promise<WorkspaceRows>;

    /**
     * Close the active workspace after pending document operations have
     * finished.
     */
    close(): Promise<void>;
}

declare global {
    /** Electron preload additions to the renderer browser window. */
    interface Window {
        workspace: WorkspaceAPI;
    }
}
