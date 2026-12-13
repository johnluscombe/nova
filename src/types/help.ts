/** Desktop bridge for opening the bundled, offline user manual. */
export interface HelpAPI {
    /** Open the manual or focus its existing window. */
    open(): Promise<void>;
}

declare global {
    /** Optional desktop help bridge; absent in browser-only rendering. */
    interface Window {
        help?: HelpAPI;
    }
}
