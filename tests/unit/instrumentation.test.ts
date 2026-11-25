import { test, expect } from "vitest";
import vm from "node:vm";
import path from "node:path";
import coverageLibrary from "istanbul-lib-coverage";
import sourceMaps from "istanbul-lib-source-maps";
import { normalizePath } from "vite";
import { coverageInstrumentation } from "../coverage/instrumentation.ts";

test("instrumentation preserves original Vue line locations instead of generated lines", async () => {
    const plugin = coverageInstrumentation();
    const transform = plugin.transform as (
        this: { getCombinedSourcemap(): unknown },
        code: string,
        id: string
    ) => { code: string } | undefined;
    // Match Vite's forward-slash IDs, including when this test runs on Windows.
    // Using path.resolve alone would hide the Windows separator mismatch.
    const file = normalizePath(path.resolve("src/Fixture.vue"));
    const source =
        "<template><div /></template>\n<script setup>\n\n\nconst result = 42;\n</script>";
    const sourceMap = {
        version: 3,
        file,
        sources: [file],
        sourcesContent: [source],
        names: [],
        mappings: "AAIA"
    };
    const context = { getCombinedSourcemap: () => sourceMap };
    const transformed = transform.call(context, "const result = 42;", file);
    const sandbox = vm.createContext({});

    vm.runInContext(transformed!.code, sandbox);

    const remapped = await sourceMaps
        .createSourceMapStore()
        .transformCoverage(
            coverageLibrary.createCoverageMap(sandbox.__coverage__)
        );

    expect(remapped.fileCoverageFor(file).getLineCoverage()).toEqual({ 5: 1 });
    expect(
        transform.call(context, "", "/node_modules/package/index.js")
    ).toBeUndefined();
    expect(
        transform.call(context, "", file + "?vue&type=style")
    ).toBeUndefined();
    expect(
        transform.call(
            context,
            "",
            normalizePath(path.resolve("src-other/Fixture.vue"))
        )
    ).toBeUndefined();
});

test("renderer instrumentation includes plugin-owned Vue panels but excludes native worker modules", () => {
    const plugin = coverageInstrumentation();
    const transform = plugin.transform as (
        this: { getCombinedSourcemap(): unknown },
        code: string,
        id: string
    ) => { code: string } | undefined;
    const file = normalizePath(
        path.resolve(
            "src-electron/electron-assets/plugins/scientific-imagery/components/SettingsPanel.vue"
        )
    );
    const context = {
        getCombinedSourcemap: () => ({
            version: 3,
            sources: [file],
            sourcesContent: ["const result = 42;"],
            names: [],
            mappings: "AAAA"
        })
    };
    expect(transform.call(context, "const result = 42;", file)?.code).toContain(
        "__coverage__"
    );
    expect(
        transform.call(
            context,
            "",
            normalizePath(
                path.resolve(
                    "src-electron/electron-assets/plugins/scientific-imagery/index.ts"
                )
            )
        )
    ).toBeUndefined();
    expect(
        transform.call(
            context,
            "",
            normalizePath(path.resolve("src-electron/electron-main.ts"))
        )
    ).toBeUndefined();
});
