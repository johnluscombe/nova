import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { manualMarkdown } from "./markdown.ts";

export default defineConfig({
    root: fileURLToPath(new URL(".", import.meta.url)),
    base: "./",
    plugins: [manualMarkdown(), vue()],
    build: {
        outDir: fileURLToPath(
            new URL("../src-electron/electron-assets/help", import.meta.url)
        ),
        emptyOutDir: true
    }
});
