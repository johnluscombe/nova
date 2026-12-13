/** Demonstrate the host Python API without importing Nova's internal implementation files. */
import type { ImagePlugin, PluginPythonAPI } from "@nova/plugin-sdk";

let python: PluginPythonAPI;

export default {
    initialize(context) {
        python = context.python;
    },
    async open(filePath) {
        // First use installs Pillow in this plugin's own cached environment.
        // Omit requirements to use only packages already available in shared Python.
        const { stdout } = await python.run("reader.py", [filePath], {
            requirements: "requirements.txt"
        });
        return JSON.parse(stdout);
    }
} satisfies ImagePlugin;
