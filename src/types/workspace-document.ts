import type { ImageInfo } from "./image";
import type { RestoredImageWindow, SavedImageWindow } from "./workspace";

/**
 * Active workspace identity and optional restored window placeholders from its
 * SQLite workspace.
 */
export interface WorkspaceInfo {
    /** Runtime identity used to reject saves from a replaced untitled workspace. */
    documentId?: string;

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
     * Restore saved or untitled work, or start a fresh untitled workspace.
     */
    restoreLast(): Promise<WorkspaceInfo | null>;

    /**
     * Persist validated window state to its saved file or private recovery copy.
     */
    saveWorkspace(
        path: string | null,
        windows: SavedImageWindow[],
        documentId?: string
    ): Promise<void>;

    /** Save the current workspace, choosing a permanent location on its first save. */
    save(documentId?: string): Promise<WorkspaceInfo | null>;

    /** Track filename changes caused by saving from a native close/replacement prompt. */
    onIdentityChanged(callback: (info: WorkspaceInfo) => void): () => void;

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
     * Start an untitled workspace after confirming any unsaved work.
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
}

declare global {
    /** Electron preload additions to the renderer browser window. */
    interface Window {
        workspace: WorkspaceAPI;
    }
}
