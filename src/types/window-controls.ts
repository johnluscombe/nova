/** Native Electron window state used by the application title-bar controls. */
export interface WindowState {
    maximized: boolean;

    /** Whether the native window occupies a macOS Space or other full-screen display. */
    fullscreen: boolean;
}

/**
 * Preload bridge for native desktop window actions and maximization and
 * full-screen
 * notifications.
 */
export interface WindowControlsAPI {
    /** Node platform identifier used to choose native title-bar conventions. */
    readonly platform: string;

    /** Open Electron Developer Tools when running the development server. */
    openDeveloperTools(): Promise<void>;

    /**
     * Read the native maximization and full-screen state.
     *
     * @returns The native maximization and full-screen state.
     */
    getState(): Promise<WindowState>;

    /**
     * Minimize the native desktop window.
     */
    minimize(): Promise<void>;

    /**
     * Toggle the native window between maximized and restored sizes.
     *
     * @returns Toggle the native window between maximized and restored sizes.
     */
    toggleMaximize(): Promise<WindowState>;

    /**
     * Request a native close, allowing the workspace save guard to finish.
     */
    close(): Promise<void>;

    /**
     * Subscribe to native maximization and full-screen updates and return an
     * unsubscribe
     * function.
     *
     * @param callback - Callback invoked when the requested operation
     * completes or changes.
     * @returns Subscribe to native maximization and full-screen updates and
     * return an unsubscribe function.
     */
    onStateChanged(callback: (state: WindowState) => void): () => void;
}

declare global {
    /** Electron preload additions to the renderer browser window. */
    interface Window {
        windowControls?: WindowControlsAPI;
    }
}
