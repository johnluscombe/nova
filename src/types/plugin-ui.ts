import type { PluginActionDialog } from "@nova/plugin-sdk";

/** Host-resolved dialog content; UI documents are resolved only by main. */
export interface HostedActionDialog extends PluginActionDialog {
    /** Ephemeral protocol URL for the invoking plugin's browser document. */
    uiUrl?: string;
}
