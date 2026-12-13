import type { ImagePlugin } from "@nova/plugin-sdk";
export default {
    async executeRibbonAction(actionId, context) {
        switch (actionId) {
            case "about":
                return {
                    message:
                        "This plugin contributes tabs, groups, and buttons to Nova Imagery's ribbon."
                };
            case "workspace-info":
            case "check":
                return {
                    message: `Active workspace: ${context.workspacePath}`
                };
            default:
                throw new Error("Unknown example action.");
        }
    }
} satisfies ImagePlugin;
