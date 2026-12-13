import assert from "node:assert/strict";
import {
    mkdtemp,
    mkdir,
    writeFile,
    readFile,
    rm,
    symlink
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import { ImagePlugins } from "../../../src-electron/image-plugins.ts";

/**
 * Create an isolated plugin directory and host, then remove the fixture
 * after the test.
 *
 * @param run - Injected process runner used to execute the operation.
 */
async function fixture(
    run: (directory: string, host: ImagePlugins) => Promise<void>
) {
    const directory = await mkdtemp(path.join(tmpdir(), "nova-plugin-test-"));

    try {
        await run(directory, new ImagePlugins(directory));
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

/**
 * Write a minimal plugin manifest and implementation for a host
 * integration test.
 *
 * @param directory - Local directory containing the relevant source or
 * generated files.
 * @param name - Display name or stable key used to identify the target.
 * @param code - Code used by plugin.
 * @param overrides - Explicit changes applied over the default configuration.
 */
async function plugin(
    directory: string,
    name: string,
    code: string,
    overrides: Record<string, unknown> = {}
) {
    const folder = path.join(directory, name);

    await mkdir(folder);
    await writeFile(
        path.join(folder, "plugin.json"),
        JSON.stringify({
            apiVersion: 1,
            id: name,
            name,
            main: "index.ts",
            extensions: ["test"],
            ...overrides
        })
    );
    await writeFile(path.join(folder, "index.ts"), code);
}

test("no plugins means no supported filters or image opening", () =>
    fixture(async (directory, host) => {
        const state = await host.reload();

        assert.equal(state.directory, directory);
        assert.deepEqual(state.plugins, []);
        assert.deepEqual(host.filters, []);
        await assert.rejects(
            host.open("missing.png"),
            /Install an image plugin/
        );
    }));

test("GeoTIFF bands are validated and remain per request across source operations", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "geo",
            `export default {
            open(file, parameters) { return { width: 4, height: 4, rasterBand: parameters.rasterBand ?? 1, rasterBandCount: 2, axes: { row: { label: 'Latitude', unit: 'degree', origin: 40, spacing: -.1 }, column: { label: 'Longitude', unit: 'degree', origin: -120, spacing: .1 } } }; },
            readPixel(file, row, column, parameters) { return { value: (parameters.rasterBand ?? 1) * 10, valueLabel: 'Source intensity' }; },
            readSlice(file, orientation, index, parameters) { return { points: [{position: 0, value: (parameters.rasterBand ?? 1) * 10}], positionLabel: 'Column', valueLabel: 'Source intensity' }; }
        };`
        );
        await host.reload();
        const file = path.join(directory, "terrain.test");
        await assert.rejects(host.selectBand(file, "geo", 2), /opened image/);
        const first = await host.open(file);
        const second = await host.selectBand(file, "geo", 2);
        assert.equal(first.rasterBand, 1);
        assert.equal(second.rasterBand, 2);
        assert.equal(second.axes?.row.unit, "degree");
        assert.equal(
            (await host.readPixel(file, "geo", 0, 0, undefined, 1)).value,
            10
        );
        assert.equal(
            (await host.readPixel(file, "geo", 0, 0, undefined, 2)).value,
            20
        );
        assert.equal(
            (await host.readSlice(file, "geo", "horizontal", 0, undefined, 2))
                .points[0]?.value,
            20
        );
        await assert.rejects(host.selectBand(file, "geo", 3), /valid band/);
        await assert.rejects(host.selectBand(file, "geo", NaN), /valid band/);
    }));

test("plugin output validation rejects escaped crops and mismatched scaling", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "invalid-output",
            `export default { open() { return {width: 4, height: 4, scaling: 'amplitude'}; }, crop() { return '/outside.png'; } };`
        );
        await host.reload();
        const file = path.join(directory, "source.test");
        await host.open(file);
        await assert.rejects(
            host.crop(file, "invalid-output", directory, {
                left: 0,
                top: 0,
                width: 2,
                height: 2,
                sourceWidth: 4,
                sourceHeight: 4
            }),
            /invalid cropped image path/
        );
        await assert.rejects(
            host.open(file, "invalid-output", "real"),
            /requested scaling/
        );
    }));

test("bundled plugins are discovered in directory order", () =>
    fixture(async directory => {
        const bundled = path.join(directory, "bundled");
        const installed = path.join(directory, "installed");
        await mkdir(bundled);
        for (const name of ["z-last", "a-first"]) {
            await plugin(
                bundled,
                name,
                "export default { open() { return {}; } };"
            );
        }
        const host = new ImagePlugins(installed, bundled);
        const state = await host.reload();
        assert.deepEqual(
            state.plugins.map(item => item.id),
            ["a-first", "z-last"]
        );
    }));

test("discovers plugins, isolates failures, invokes plugin-owned file I/O, and reloads additions", () =>
    fixture(async (directory, host) => {
        await host.reload();
        await plugin(directory, "a-broken", "export default {};");
        await plugin(
            directory,
            "b-version",
            "export default { open() { return {}; } };",
            { apiVersion: 99 }
        );
        await plugin(
            directory,
            "c-working",
            `import {readFile} from 'node:fs/promises'; export default { async open(file) { return {width: Number(await readFile(file, 'utf8')), height: 2}; } };`
        );

        const state = await host.reload();

        assert.equal(state.plugins.length, 1);
        assert.equal(state.errors.length, 2);
        assert.deepEqual(host.filters[0]!.extensions, ["test"]);

        const file = path.join(directory, "image.TEST");

        await writeFile(file, "8");
        const { metadata, ...opened } = await host.open(file);
        assert.equal(metadata?.["File size"], "1 byte");
        assert.deepEqual(opened, {
            name: "image.TEST",
            path: file,
            pluginId: "c-working",
            pluginName: "c-working",
            width: 8,
            height: 2
        });
        await assert.rejects(
            host.open("unknown.png"),
            /No installed image plugin/
        );
        await rm(path.join(directory, "c-working"), { recursive: true });
        assert.equal((await host.reload()).plugins.length, 0);
    }));

test("tries subsequent matching decoders after decline, failure, or invalid output", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "a-decline",
            "export default {canOpen() { return false; }, open() { throw new Error('should not run'); }};"
        );
        await plugin(
            directory,
            "b-fail",
            "export default {open() { throw new Error('bad decode'); }};"
        );
        await plugin(
            directory,
            "c-invalid",
            "export default {open() { return {previewDataUrl: 'javascript:alert(1)'}; }};"
        );
        await plugin(
            directory,
            "d-ok",
            "export default {open() { return {width: 3, height: 4}; }};"
        );
        await host.reload();
        assert.equal((await host.open("file.test")).pluginId, "d-ok");
        await rm(path.join(directory, "d-ok"), { recursive: true });
        await host.reload();
        await assert.rejects(host.open("file.test"), /bad decode/);
    }));

test("rejects escaping entry paths and duplicate IDs", () =>
    fixture(async (directory, host) => {
        await writeFile(
            path.join(directory, "outside.ts"),
            "export default {open() {return {};}};"
        );
        await plugin(directory, "a-escape", "", { main: "../outside.ts" });
        await plugin(
            directory,
            "b-first",
            "export default {open() {return {};}};",
            { id: "shared" }
        );
        await plugin(
            directory,
            "c-duplicate",
            "export default {open() {return {};}};",
            { id: "shared" }
        );

        const state = await host.reload();

        assert.equal(state.plugins.length, 1);
        assert.equal(state.errors.length, 2);
    }));

test("bundled plugins load without user installation and user overrides take priority", () =>
    fixture(async directory => {
        const bundled = path.join(directory, "bundled");
        const user = path.join(directory, "user");

        await mkdir(bundled);
        await mkdir(user);
        await plugin(
            bundled,
            "default",
            "export default {open() {return {width: 10};}};",
            { id: "shared" }
        );

        const host = new ImagePlugins(user, bundled);

        assert.equal((await host.reload()).plugins.length, 1);
        assert.equal((await host.open("file.test")).width, 10);
        await plugin(
            user,
            "override",
            "export default {open() {return {width: 20};}};",
            { id: "shared" }
        );
        assert.equal((await host.reload()).plugins.length, 1);
        assert.equal((await host.open("file.test")).width, 20);
        await rm(path.join(user, "override"), { recursive: true });
        await plugin(user, "broken", "export default {};", { id: "shared" });

        const state = await host.reload();

        assert.equal(state.plugins.length, 1);
        assert.equal(state.errors.length, 1);
        assert.equal((await host.open("file.test")).width, 10);
    }));

test("vector plugin reads SVG and host accepts a vector preview", () =>
    fixture(async directory => {
        const { default: vector } =
            await import("../../../src-electron/electron-assets/plugins/vector/index.ts");
        const file = path.join(directory, "sample.svg");
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>';

        await writeFile(file, svg);

        const result = await vector.open(file);

        assert.equal(
            Buffer.from(
                result.previewDataUrl!.split(",")[1]!,
                "base64"
            ).toString(),
            svg
        );
        await plugin(
            directory,
            "vector",
            `export default {open() {return ${JSON.stringify(result)};}};`,
            { extensions: ["svg"] }
        );

        const host = new ImagePlugins(directory);

        await host.reload();
        const opened = await host.open(file);
        assert.equal(opened.previewDataUrl, result.previewDataUrl);
        assert.equal(opened.metadata?.Format, "SVG");
        assert.equal(
            opened.metadata?.["File size"],
            `${Buffer.byteLength(svg)} bytes`
        );
        assert.equal(opened.metadata?.["MIME type"], "image/svg+xml");
        assert.ok(
            Number.isFinite(
                Date.parse(String(opened.metadata?.["Last modified (UTC)"]))
            )
        );
        assert.ok(opened.metadata?.["File created (UTC)"]);

        await writeFile(file, "not an SVG");
        await assert.rejects(vector.open(file), /does not contain an SVG/);
    }));

test("ribbon-only plugins contribute controls and dispatch only declared actions", () =>
    fixture(async (directory, host) => {
        const ribbon = {
            tabs: [
                {
                    id: "tools",
                    label: "Tools",
                    groups: [
                        {
                            id: "inspect",
                            label: "Inspect",
                            buttons: [
                                {
                                    id: "run",
                                    label: "Run",
                                    icon: "info",
                                    requiresWorkspace: true
                                }
                            ]
                        }
                    ]
                }
            ]
        };

        await plugin(
            directory,
            "ribbon",
            `export default {executeRibbonAction(id, context, parameters) {if (parameters.python !== '/custom/python') throw new Error('Missing parameters'); return {message: id + ':' + context.workspacePath};}};`,
            { extensions: [], ribbon, parameters: { python: "/custom/python" } }
        );

        const state = await host.reload();

        assert.equal(state.errors.length, 0);
        assert.deepEqual(state.plugins[0]!.ribbon, ribbon);
        assert.deepEqual(host.filters, []);
        await assert.rejects(
            host.executeRibbonAction("ribbon", "run", { workspacePath: null }),
            /Open a workspace/
        );
        assert.deepEqual(
            await host.executeRibbonAction("ribbon", "run", {
                workspacePath: "/test.nova"
            }),
            { message: "run:/test.nova" }
        );
        await assert.rejects(
            host.executeRibbonAction("ribbon", "unknown", {
                workspacePath: null
            }),
            /Unknown plugin/
        );
        await assert.rejects(
            host.executeRibbonAction("missing", "run", { workspacePath: null }),
            /Unknown plugin/
        );
    }));

test("invalid ribbon declarations and missing action handlers are isolated", () =>
    fixture(async (directory, host) => {
        const button = { id: "run", label: "Run" };
        const ribbon = {
            tabs: [
                {
                    id: "home",
                    label: "Home",
                    groups: [{ id: "image", label: "Image", buttons: [button] }]
                }
            ]
        };

        await plugin(directory, "missing-handler", "export default {};", {
            extensions: [],
            ribbon
        });
        await plugin(
            directory,
            "duplicate",
            "export default {executeRibbonAction() {}};",
            {
                extensions: [],
                ribbon: {
                    tabs: [
                        {
                            ...ribbon.tabs[0],
                            groups: [
                                {
                                    ...ribbon.tabs[0]!.groups[0],
                                    buttons: [button, button]
                                }
                            ]
                        }
                    ]
                }
            }
        );
        await plugin(
            directory,
            "bad-icon",
            "export default {executeRibbonAction() {}};",
            {
                extensions: [],
                ribbon: {
                    tabs: [
                        {
                            ...ribbon.tabs[0],
                            groups: [
                                {
                                    ...ribbon.tabs[0]!.groups[0],
                                    buttons: [
                                        {
                                            ...button,
                                            icon: "img:https://example.com/icon.png"
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            }
        );

        const state = await host.reload();

        assert.equal(state.plugins.length, 0);
        assert.equal(state.errors.length, 3);
    }));

test("plugin action exceptions and invalid results are reported", () =>
    fixture(async (directory, host) => {
        const ribbon = {
            tabs: [
                {
                    id: "home",
                    label: "Home",
                    groups: [
                        {
                            id: "image",
                            label: "Image",
                            buttons: [
                                { id: "fail", label: "Fail" },
                                { id: "invalid", label: "Invalid" }
                            ]
                        }
                    ]
                }
            ]
        };

        await plugin(
            directory,
            "actions",
            "export default {executeRibbonAction(id) {if (id === 'fail') {throw new Error('action failed');} return {message: 42};}};",
            { extensions: [], ribbon, parameters: { python: "/custom/python" } }
        );
        await host.reload();
        await assert.rejects(
            host.executeRibbonAction("actions", "fail", {
                workspacePath: null
            }),
            /action failed/
        );
        await assert.rejects(
            host.executeRibbonAction("actions", "invalid", {
                workspacePath: null
            }),
            /Invalid plugin action result/
        );
    }));

test("passes plugin parameters to image handlers and rejects malformed parameters", () =>
    fixture(async directory => {
        await plugin(
            directory,
            "configured",
            `export default {
            canOpen(file, parameters) {
                if (parameters.python !== '/custom/python' || !Object.isFrozen(parameters)) throw new Error('Missing parameters');
                return true;
            },
            open(file, parameters) { return { width: parameters.size }; }
        };`,
            {
                parameters: {
                    python: "/custom/python",
                    size: 42,
                    enabled: true,
                    optional: null
                }
            }
        );

        const host = new ImagePlugins(directory);

        assert.equal((await host.reload()).plugins.length, 1);
        assert.equal((await host.open("file.test")).width, 42);

        for (const [index, parameters] of [
            [],
            null,
            "python",
            { nested: {} }
        ].entries()) {
            await plugin(
                directory,
                `invalid-${index}`,
                "export default { open() { return {}; } };",
                { parameters }
            );

            const state = await host.reload();

            assert.equal(state.plugins.length, 1);
            assert.match(state.errors.join(), /Plugin parameters/);
        }
    }));

test("preserves scalar metadata and rejects invalid plugin metadata", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "metadata",
            `export default { open() { return { metadata: { Collector: 'Example', Spacing: 1.5, Calibrated: false, Missing: null } }; } };`
        );
        await host.reload();
        assert.deepEqual((await host.open("file.test")).metadata, {
            Collector: "Example",
            Spacing: 1.5,
            Calibrated: false,
            Missing: null
        });
        await plugin(
            directory,
            "invalid-metadata",
            `export default { open() { return { metadata: { nested: {} } }; } };`
        );
        await host.reload();
        await assert.rejects(
            host.open("file.test", "invalid-metadata"),
            /Invalid image metadata/
        );
    }));

test("preserves statistics and rejects nested statistics", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "stats",
            `export default { open() { return { statistics: { Mean: 2, Basis: 'Sampled amplitude' } }; } };`
        );
        await host.reload();
        assert.deepEqual((await host.open("file.test")).statistics, {
            Mean: 2,
            Basis: "Sampled amplitude"
        });
        await plugin(
            directory,
            "bad-stats",
            `export default { open() { return { statistics: { Mean: [] } }; } };`
        );
        await host.reload();
        await assert.rejects(
            host.open("file.test", "bad-stats"),
            /Invalid image statistics/
        );
    }));

test("rejects malformed dimensions and previews rather than passing them to the renderer", () =>
    fixture(async (directory, host) => {
        const results = [
            "null",
            "{ width: 0 }",
            "{ height: 1.5 }",
            "{ previewDataUrl: 'javascript:alert(1)' }",
            "{ metadata: { bad: Infinity } }",
            "{ statistics: { bad: [] } }"
        ];

        for (const [index, result] of results.entries()) {
            await plugin(
                directory,
                `bad-${index}`,
                `export default { open() { return ${result}; } };`
            );
        }

        await host.reload();

        for (let index = 0; index < 6; index++) {
            await assert.rejects(
                host.open("file.test", `bad-${index}`),
                /Invalid|Preview must/
            );
        }
    }));

test("ignores loose files, rejects plugins with no contribution, and permits silent actions", () =>
    fixture(async (directory, host) => {
        await writeFile(path.join(directory, "README.txt"), "not a plugin");
        await plugin(directory, "empty", "export default {};", {
            extensions: []
        });

        const ribbon = {
            tabs: [
                {
                    id: "home",
                    label: "Home",
                    groups: [
                        {
                            id: "tools",
                            label: "Tools",
                            buttons: [{ id: "run", label: "Run" }]
                        }
                    ]
                }
            ]
        };

        await plugin(
            directory,
            "silent",
            "export default { executeRibbonAction() {} };",
            { extensions: [], ribbon }
        );

        const status = await host.reload();

        assert.match(
            status.errors.join(),
            /must provide image types or ribbon tabs/
        );
        assert.deepEqual(
            await host.executeRibbonAction("silent", "run", {
                workspacePath: null
            }),
            {}
        );
    }));

test("source slices validate the opened image, orientation, index and returned samples", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "slices",
            `export default {
            open() { return { width: 4, height: 3 }; },
            readSlice(file, orientation, index) {
                if (index === 2) return { positionLabel: 'Column', valueLabel: 'Amplitude', points: [{ position: 0, value: Infinity }] };
                return { positionLabel: 'Column', valueLabel: 'Amplitude', points: [{ position: 0, value: 5 }, { position: 3, value: null }] };
            }
        };`
        );
        await host.reload();
        await assert.rejects(
            host.readSlice("file.test", "slices", "horizontal", 0),
            /Open an image/
        );
        assert.equal((await host.open("file.test")).supportsSourceSlices, true);
        assert.deepEqual(
            (await host.readSlice("file.test", "slices", "horizontal", 1))
                .points,
            [
                { position: 0, value: 5 },
                { position: 3, value: null }
            ]
        );

        for (const index of [-1, 0.5, 3]) {
            await assert.rejects(
                host.readSlice("file.test", "slices", "horizontal", index),
                /outside/
            );
        }

        await assert.rejects(
            host.readSlice("file.test", "slices", "diagonal" as never, 0),
            /outside/
        );
        await assert.rejects(
            host.readSlice("file.test", "slices", "horizontal", 2),
            /invalid slice data/
        );
    }));

test("scaling is restricted to opened images and their advertised modes", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "scaling",
            `export default {
            open(file, parameters, scaling = 'amplitude') {
                return { width: 4, height: 3, scaling, scalingOptions: ['amplitude', 'real'], metadata: { Scaling: scaling } };
            },
            readSlice(file, orientation, index, parameters, scaling = 'amplitude') {
                return { points: [{position: 0, value: scaling === 'real' ? -3 : 5}], positionLabel: 'Column', valueLabel: scaling };
            }
        };`
        );
        await host.reload();
        await assert.rejects(
            host.rescale("file.test", "scaling", "real"),
            /unavailable/
        );
        await host.open("file.test");

        const image = await host.rescale("file.test", "scaling", "real");

        assert.equal(image.scaling, "real");
        assert.equal(image.metadata?.Scaling, "real");

        const slice = await host.readSlice(
            "file.test",
            "scaling",
            "horizontal",
            1,
            "real"
        );

        assert.equal(slice.points[0]?.value, -3);
        await assert.rejects(
            host.rescale("file.test", "scaling", "rcs"),
            /unavailable/
        );
        await assert.rejects(
            host.readSlice("file.test", "scaling", "horizontal", 1, "rcs"),
            /unavailable/
        );
    }));

test("invalid scaling capabilities are rejected", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "scaling",
            `export default {
            open() { return { scaling: 'unknown', scalingOptions: ['unknown'] }; }
        };`
        );
        await host.reload();
        await assert.rejects(
            host.open("file.test"),
            /Invalid image scaling options/
        );
    }));

test("source pixel reads validate coordinates, capabilities, scaling and numeric results", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "pixels",
            `export default {
            open() { return {width: 8, height: 4, scaling: 'amplitude', scalingOptions: ['amplitude', 'relative-power'], peakPower: 100}; },
            readPixel(file, row, column, parameters, scaling, peakPower) {
                if (column === 6) return {value: Infinity, valueLabel: 'bad'};
                if (column === 7) return {value: null, valueLabel: 'Source amplitude'};
                return {value: scaling === 'relative-power' ? peakPower : row * 8 + column, valueLabel: 'Source amplitude'};
            }
        };`
        );
        await host.reload();
        await assert.rejects(
            host.readPixel("file.test", "pixels", 0, 0),
            /Open an image/
        );
        assert.equal((await host.open("file.test")).supportsSourcePixels, true);
        assert.equal(
            (await host.readPixel("file.test", "pixels", 2, 3)).value,
            19
        );
        assert.equal(
            (
                await host.readPixel(
                    "file.test",
                    "pixels",
                    0,
                    0,
                    "relative-power"
                )
            ).value,
            100
        );
        assert.equal(
            (await host.readPixel("file.test", "pixels", 0, 7)).value,
            null
        );

        for (const [row, column] of [
            [-1, 0],
            [0, -1],
            [4, 0],
            [0, 8],
            [0.5, 1],
            [NaN, 0]
        ]) {
            await assert.rejects(
                host.readPixel("file.test", "pixels", row!, column!),
                /outside/
            );
        }

        await assert.rejects(
            host.readPixel("file.test", "pixels", 0, 0, "rcs"),
            /unavailable/
        );
        await assert.rejects(
            host.readPixel("file.test", "pixels", 0, 6),
            /invalid pixel data/
        );
    }));

test("plugin axes preserve physical coordinates and reject invalid metadata", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "axes",
            `export default {
            open(file) {
                return {width: 8, height: 4, axes: {
                    row: {label: 'Down-range', unit: 'm', origin: -4, spacing: 2},
                    column: {label: 'Cross-range', unit: 'm', origin: -2, spacing: file.includes('invalid') ? 0 : 0.5}
                }};
            }
        };`
        );
        await host.reload();

        const image = await host.open("file.test");

        assert.deepEqual(image.axes?.column, {
            label: "Cross-range",
            unit: "m",
            origin: -2,
            spacing: 0.5
        });
        await assert.rejects(host.open("invalid.test"), /Invalid image axes/);
    }));

test("source regions validate polygon geometry, scaling and percentile results", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "regions",
            `export default {
        open() {return {width: 8,height:4,scaling:'amplitude',scalingOptions:['amplitude','real'],peakPower:100};},
        readRegion(file,polygon,parameters,scaling,peakPower) {
            return {statistics:{'50th percentile':scaling === 'real' ? -3 : peakPower},valueLabel:'Source value',sampleCount:4,sampled:false};
        }
    };`
        );
        await host.reload();

        const points = [
            { row: 0, column: 0 },
            { row: 0, column: 2 },
            { row: 2, column: 2 },
            { row: 2, column: 0 }
        ];

        await assert.rejects(
            host.readRegion("file.test", "regions", points),
            /Open an image/
        );
        assert.equal(
            (await host.open("file.test")).supportsSourceRegions,
            true
        );
        assert.equal(
            (await host.readRegion("file.test", "regions", points)).statistics[
                "50th percentile"
            ],
            100
        );
        assert.equal(
            (await host.readRegion("file.test", "regions", points, "real"))
                .statistics["50th percentile"],
            -3
        );
        await assert.rejects(
            host.readRegion("file.test", "regions", points, "rcs"),
            /unavailable/
        );
        await assert.rejects(
            host.readRegion("file.test", "regions", [
                { row: -1, column: 0 },
                ...points.slice(1)
            ]),
            /inside/
        );
    }));

test("crop requests validate the selected source bounds and generated output location", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "crop",
            `import path from 'node:path'; export default { open() { return {width:16,height:12}; }, async crop(source,directory) { return path.join(directory,'crop.test'); } };`
        );
        await host.reload();

        const selection = {
            left: 2,
            top: 3,
            width: 8,
            height: 6,
            sourceWidth: 16,
            sourceHeight: 12
        };

        await assert.rejects(
            host.crop("source.test", "crop", directory, selection),
            /Open an image/
        );
        await host.open("source.test");
        await assert.rejects(
            host.crop("source.test", "crop", directory, {
                ...selection,
                width: 20
            }),
            /inside the image/
        );

        const result = await host.crop(
            "source.test",
            "crop",
            directory,
            selection
        );

        assert.equal(result.path, path.join(directory, "crop.test"));
        assert.equal(result.supportsCrop, true);
    }));

test("source reads can be disabled per image even when its plugin implements those methods", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "mixed",
            `export default {
            open() { return { width: 8, height: 4, supportsSourcePixels: false, supportsSourceSlices: false, supportsSourceRegions: false }; },
            readPixel() { throw Error('Should use preview inspection'); },
            readSlice() { throw Error('Should use preview slicing'); },
            readRegion() { throw Error('Should use preview statistics'); }
        };`
        );
        await host.reload();
        const image = await host.open("ordinary.test");

        assert.equal(image.supportsSourcePixels, undefined);
        assert.equal(image.supportsSourceSlices, undefined);
        assert.equal(image.supportsSourceRegions, undefined);
        await assert.rejects(
            host.readPixel(image.path, image.pluginId, 0, 0),
            /source pixel support/
        );
        await assert.rejects(
            host.readSlice(image.path, image.pluginId, "horizontal", 0),
            /source slice support/
        );
        await assert.rejects(
            host.readRegion(image.path, image.pluginId, []),
            /source region support/
        );
        await assert.rejects(
            host.colorScale(image.path, image.pluginId, undefined),
            /source color scale support/
        );
    }));

test("raster exports choose the matching provider, preserve options, and reject invalid scaling", () =>
    fixture(async (directory, host) => {
        const code = `import { writeFile } from 'node:fs/promises'; export default {
            open() { return {}; },
            async exportImage(input, output, parameters, scaling, colorScale) {
                await writeFile(output, JSON.stringify({ input, parameters, scaling, colorScale }));
            }
        };`;
        await plugin(directory, "nova.raster", code, {
            extensions: ["png"],
            parameters: { python: "raster-python" }
        });
        await plugin(directory, "nova.nga-imagery-reader", code, {
            extensions: ["sicd"],
            parameters: { python: "radar-python" }
        });
        await host.reload();
        const output = path.join(directory, "export.json");
        const { readFile } = await import("node:fs/promises");
        const color = {
            minimum: 0,
            maximum: 10,
            colors: ["#000000", "#ffffff"]
        };
        for (const [input, interpreter] of [
            ["source.sicd", "radar-python"],
            ["source.png", "raster-python"]
        ]) {
            await host.exportRaster(input!, output, "real", color);
            assert.deepEqual(JSON.parse(await readFile(output, "utf8")), {
                input,
                parameters: { python: interpreter },
                scaling: "real",
                colorScale: color
            });
        }
        await assert.rejects(
            host.exportRaster("source.png", output, "invalid" as never),
            /Invalid export scaling/
        );
        await host.exportRaster("source.png", output);
        assert.equal(
            JSON.parse(await readFile(output, "utf8")).scaling,
            undefined
        );
        await rm(path.join(directory, "nova.raster"), {
            recursive: true,
            force: true
        });
        await host.reload();
        await host.exportRaster("source.png", output);
        assert.equal(
            JSON.parse(await readFile(output, "utf8")).parameters.python,
            "radar-python"
        );
    }));

test("exports without a suitable provider explain how to enable them", () =>
    fixture(async (_directory, host) => {
        await assert.rejects(
            host.exportRaster("source.png", "out.png"),
            /requires a raster export plugin/
        );
    }));

test("decoders cannot advertise malformed capabilities, scaling, power references, or axes", () =>
    fixture(async (directory, host) => {
        const invalid = [
            { supportsSourcePixels: "yes" },
            { scalingOptions: ["real"], scaling: "amplitude" },
            { peakPower: -1 },
            { width: 0 },
            {
                axes: {
                    row: {
                        label: "Distance",
                        unit: "m",
                        origin: 0,
                        spacing: 1
                    },
                    column: {
                        label: "Distance",
                        unit: "m",
                        origin: 0,
                        spacing: 1
                    }
                }
            }
        ];
        for (const [index, result] of invalid.entries()) {
            await plugin(
                directory,
                `bad-${index}`,
                `export default { open() { return ${JSON.stringify(result)}; } };`
            );
        }
        await host.reload();
        for (const index of invalid.keys()) {
            await assert.rejects(
                host.open("source.test", `bad-${index}`),
                /Invalid image/
            );
        }
    }));

test("recognized vendor SLC TIFFs use Scientific Imagery while ordinary TIFFs remain Raster", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "nova.capella",
            `export default {
            canOpen(file) { return file.includes('vendor'); },
            open() { return { width: 8, height: 4, metadata: { Format: 'Capella SLC' }, supportsCrop: false }; }
        };`,
            { extensions: ["tif", "tiff"], imageTab: "Capella" }
        );
        await plugin(
            directory,
            "nova.raster",
            `export default {
            open() { return { width: 8, height: 4, metadata: { Format: 'TIFF' } }; }
        };`,
            { extensions: ["tif", "tiff"] }
        );
        await host.reload();
        for (const requested of [undefined]) {
            assert.equal(
                (await host.open("vendor.tif", requested)).pluginId,
                "nova.capella"
            );
            assert.equal(
                (await host.open("ordinary.tif", requested)).pluginId,
                "nova.raster"
            );
        }
    }));

test("plugins receive lazy shared Python services through initialize", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "test.python",
            `let context;
        export default {
            initialize(value) { context = value; },
            open() { return { width: 1, height: 1, metadata: { id: context.pluginId, python: typeof context.python.run, resolver: typeof context.python.resolve } }; }
        };`
        );
        await host.reload();
        const image = await host.open("source.test");
        assert.deepEqual(image.metadata, {
            id: "test.python",
            python: "function",
            resolver: "function"
        });
    }));

test("native filename prefixes route extensionless products and remain validated", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "ceos",
            `export default { open() { return { width: 8, height: 4 }; } };`,
            { extensions: [], filenamePrefixes: ["LED-ALOS2"] }
        );
        assert.equal((await host.reload()).plugins.length, 1);
        const file = path.join(
            directory,
            "led-alos2000000000-240101-UBSL1.1__A"
        );
        assert.equal((await host.open(file)).pluginId, "ceos");
        assert.ok(host.filters.some(filter => filter.extensions.includes("*")));
        await assert.rejects(
            host.open(path.join(directory, "unknown.bin")),
            /No installed image plugin/
        );
        await plugin(directory, "bad-prefix", `export default { open() {} };`, {
            filenamePrefixes: ["../"]
        });
        const status = await host.reload();
        assert.equal(status.plugins.length, 1);
        assert.match(status.errors.join(" "), /Invalid image plugin manifest/);
    }));

test("exact native filenames route product.xml without claiming unrelated XML", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "native-name",
            `export default { open() { return { width: 8, height: 4 }; } };`,
            { extensions: [], filenames: ["product.xml"] }
        );
        assert.equal((await host.reload()).plugins.length, 1);
        assert.equal(
            (await host.open(path.join(directory, "PRODUCT.XML"))).pluginId,
            "native-name"
        );
        await assert.rejects(
            host.open(path.join(directory, "annotation.xml")),
            /No installed image plugin/
        );
        assert.ok(host.filters.some(filter => filter.extensions.includes("*")));
        await plugin(directory, "bad-name", `export default {};`, {
            extensions: [],
            filenames: ["../product.xml"]
        });
        const state = await host.reload();
        assert.equal(state.plugins.length, 1);
        assert.match(state.errors.join(" "), /Invalid image plugin manifest/);
    }));

test("scientific imagery keeps reader metadata and gains readable source-file details", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "scientific",
            `export default { open() { return { metadata: { Format: 'Test radar', Acquisition: 'Original collection' } }; } };`,
            { imageTab: "Radar" }
        );
        const file = path.join(directory, "radar.test");
        await writeFile(file, Buffer.alloc(2500));
        await host.reload();
        const image = await host.open(file);
        assert.equal(image.metadata?.Format, "Test radar");
        assert.equal(image.metadata?.Acquisition, "Original collection");
        assert.equal(image.metadata?.["File size"], "2.5 kB");
        assert.ok(
            Number.isFinite(
                Date.parse(String(image.metadata?.["Last modified (UTC)"]))
            )
        );
        assert.ok(image.metadata?.["File created (UTC)"]);
    }));

test("plugins supply source-selector labels and interpret their own sidecar axes", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "custom-reader",
            `export default {
            open() { return { width: 4, height: 3, sourceSelectorLabel: 'Acquisition channel' }; },
            interpretMetadataAxes(value) {
                if (!value.customGrid) return undefined;
                return { schema: 'Custom grid', automatic: false, axes: {
                    row: { label: 'Along track', unit: 'm', origin: 0, spacing: 2 },
                    column: { label: 'Across track', unit: 'm', origin: 10, spacing: 3 }
                } };
            }
        };`
        );
        await host.reload();
        const image = await host.open("file.test");
        assert.equal(image.sourceSelectorLabel, "Acquisition channel");
        const attachments = await host.interpretMetadata(
            [
                {
                    path: "custom.json",
                    name: "custom.json",
                    data: { customGrid: true }
                },
                { path: "unrelated.json", name: "unrelated.json", data: {} }
            ],
            image
        );
        assert.equal(attachments[0]?.axisInterpretation?.schema, "Custom grid");
        assert.equal(attachments[0]?.axisInterpretation?.automatic, false);
        assert.equal(attachments[0]?.axisInterpretation?.width, 4);
        assert.equal(attachments[1]?.axisInterpretation, undefined);
    }));

test("invalid plugin metadata axes remain attachment errors", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "invalid-grid",
            `export default {
            open() { return { width: 4, height: 3 }; },
            interpretMetadataAxes() { return { schema: 'Bad grid', automatic: true, axes: {} }; }
        };`
        );
        await host.reload();
        const image = await host.open("file.test");
        const [attachment] = await host.interpretMetadata(
            [{ path: "bad.json", name: "bad.json", data: {} }],
            image
        );
        assert.match(attachment?.axesError ?? "", /Invalid image axes/);
        assert.equal(attachment?.axisInterpretation, undefined);
    }));

test("installed scientific plugins interpret native sidecars through the shared toolkit", () =>
    fixture(async directory => {
        const host = new ImagePlugins(
            directory,
            path.resolve("src-electron/electron-assets/plugins"),
            path.resolve("node_modules/@nova/nga-imagery-reader/dist")
        );
        const state = await host.reload();
        assert.deepEqual(state.errors, []);
        const [attachment] = await host.interpretMetadata(
            [
                {
                    path: "native.json",
                    name: "native.json",
                    data: {
                        SICD: {
                            ImageData: {
                                NumRows: 3,
                                NumCols: 4,
                                FirstRow: 0,
                                FirstCol: 0,
                                SCPPixel: { Row: 1, Col: 2 }
                            },
                            Grid: {
                                Type: "XRGYCR",
                                Row: { SS: 2 },
                                Col: { SS: 0.5 }
                            }
                        }
                    }
                }
            ],
            {
                name: "native.nitf",
                width: 4,
                height: 3,
                metadata: { Format: "SICD / NITF" }
            }
        );
        assert.equal(attachment?.axisInterpretation?.schema, "SICD");
        assert.equal(attachment?.axisInterpretation?.automatic, true);
        assert.equal(attachment?.axisInterpretation?.axes.row.origin, -2);
        assert.equal(attachment?.axisInterpretation?.axes.column.origin, -1);
    }));

test("reader-provided per-pixel and per-slice coordinates are preserved and validated", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "coordinates",
            `export default {
            open() { return { width: 4, height: 3 }; },
            readPixel(file, row) { return { value: 2, valueLabel: 'Amplitude', coordinates: [{ label: 'Frequency', unit: 'GHz', value: row === 2 ? Infinity : 9.6 }] }; },
            readSlice(file, orientation, index) { return { points: [{position: 0, value: 2}], positionLabel: 'Sample', valueLabel: 'Amplitude', positionAxis: {label: 'Relative arrival time', unit: 'µs', origin: -2, spacing: index === 2 ? 0 : 0.01} }; }
        };`
        );
        await host.reload();
        await host.open("file.test");
        assert.deepEqual(
            (await host.readPixel("file.test", "coordinates", 0, 0))
                .coordinates,
            [{ label: "Frequency", unit: "GHz", value: 9.6 }]
        );
        assert.equal(
            (await host.readSlice("file.test", "coordinates", "horizontal", 0))
                .positionAxis?.unit,
            "µs"
        );
        await assert.rejects(
            host.readPixel("file.test", "coordinates", 2, 0),
            /Invalid image axes/
        );
        await assert.rejects(
            host.readSlice("file.test", "coordinates", "horizontal", 2),
            /Invalid image axes/
        );
    }));

test("a compiled external development entry loads without copying into the installation", () =>
    fixture(async directory => {
        const development = path.join(directory, "external-dist");
        await mkdir(development);
        await writeFile(
            path.join(development, "plugin.json"),
            JSON.stringify({
                apiVersion: 1,
                id: "external.sdk",
                name: "External SDK",
                main: "index.js",
                extensions: ["sdkdemo"]
            })
        );
        await writeFile(
            path.join(development, "index.js"),
            'export default {open() {return {width: 1, height: 1, metadata: {External: true}};}, async readMetadata() {return {format: "json", content: "{\\"external\\":true}"};}};'
        );
        const source = path.join(directory, "source.sdkdemo");
        await writeFile(source, "example");
        const host = new ImagePlugins(
            path.join(directory, "installed"),
            undefined,
            development
        );
        const status = await host.reload();
        assert.deepEqual(status.errors, []);
        assert.equal((await host.open(source)).metadata?.External, true);
        assert.equal(
            JSON.parse((await host.rawMetadata(source, "external.sdk")).content)
                .external,
            true
        );
    }));

test("ribbon workflows receive desktop services and return validated product paths", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "processing",
            `export default {
            async executeRibbonAction(id, context) {
                const path = await context.files.open({title: 'Source', extensions: ['sicd']});
                return {message: 'Processed', outputFiles: [path]};
            }
        };`,
            {
                extensions: [],
                ribbon: {
                    tabs: [
                        {
                            id: "processing",
                            label: "Processing",
                            groups: [
                                {
                                    id: "products",
                                    label: "Products",
                                    buttons: [
                                        { id: "process", label: "Process" }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            }
        );
        await host.reload();
        const source = path.join(directory, "processed.sicd");
        const execute = (selected: string) =>
            host.executeRibbonAction("processing", "process", {
                workspacePath: null,
                files: {
                    async open() {
                        return selected;
                    },
                    async save() {
                        return null;
                    }
                }
            });
        assert.deepEqual(await execute(source), {
            message: "Processed",
            outputFiles: [source]
        });
        await assert.rejects(
            execute("relative.sicd"),
            /Invalid plugin action result/
        );
    }));

test("ribbon processing validates opened source identity and selected band", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "source",
            `export default {open() {return {width: 2, height: 2, rasterBand: 1, rasterBandCount: 2, productType: "cphd"};}};`
        );
        await plugin(
            directory,
            "processor",
            `export default {executeRibbonAction(id, context) {return {message: JSON.stringify(context.activeImage)};}};`,
            {
                extensions: [],
                ribbon: {
                    tabs: [
                        {
                            id: "process",
                            label: "Process",
                            groups: [
                                {
                                    id: "products",
                                    label: "Products",
                                    buttons: [
                                        {
                                            id: "run",
                                            label: "Run",
                                            sourcePlugins: ["source"],
                                            sourceProductTypes: ["cphd"]
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            }
        );
        await host.reload();
        const file = path.join(directory, "source.test");
        await writeFile(file, "source");
        assert.equal((await host.open(file)).productType, "cphd");
        const execute = (
            activeImage: import("@nova/plugin-sdk").RibbonActionImage | null
        ) =>
            host.executeRibbonAction("processor", "run", {
                workspacePath: null,
                activeImage
            });
        await assert.rejects(execute(null), /compatible image window/);
        await assert.rejects(
            execute({
                path: path.join(directory, "unopened.test"),
                pluginId: "source"
            }),
            /must be opened/
        );
        await assert.rejects(
            execute({ path: file, pluginId: "source", band: 3 }),
            /Invalid active product selection/
        );
        const selected = {
            path: file,
            pluginId: "source",
            band: 2,
            productType: "cphd"
        };
        assert.equal(
            (await execute({ ...selected, productType: "sidd" })).message,
            JSON.stringify(selected)
        );
    }));

// Directory entries report symlinks separately from directories on every platform.
test("discovery follows multiple linked plugin builds and ignores file links", () =>
    fixture(async (directory, host) => {
        const builds = await mkdtemp(
            path.join(tmpdir(), "nova-plugin-builds-")
        );
        try {
            for (const name of ["reader", "processor"]) {
                await plugin(
                    builds,
                    name,
                    "export default {open() {return {width: 2, height: 2};}};"
                );
                await symlink(
                    path.join(builds, name),
                    path.join(directory, name),
                    process.platform === "win32" ? "junction" : "dir"
                );
            }
            await writeFile(path.join(builds, "notes.txt"), "Not a plugin");
            // Windows file symlinks require privileges; directory junctions do not.
            if (process.platform !== "win32") {
                await symlink(
                    path.join(builds, "notes.txt"),
                    path.join(directory, "notes")
                );
            }
            const state = await host.reload();
            assert.deepEqual(state.errors, []);
            assert.deepEqual(state.plugins.map(plugin => plugin.id).sort(), [
                "processor",
                "reader"
            ]);
            assert.equal((await host.open("image.test")).width, 2);
        } finally {
            await rm(builds, { recursive: true, force: true });
        }
    }));

test("reader companions are limited to the import batch and native-copy policy stays with the source", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "paired",
            `export default {
            open() {return {width: 2, height: 2, supportsNativeSave: false};},
            referencedFiles(file) {return file.endsWith('bad.test') ? ['relative'] : [file, file + '.payload', '/unselected.payload'];}
        };`
        );
        await host.reload();
        const source = path.join(directory, "source.test");
        const payload = source + ".payload";
        assert.deepEqual(
            await host.importCompanions([source, payload]),
            new Set([payload])
        );
        assert.equal(host.canSaveNative(source, "paired"), true);
        assert.equal((await host.open(source)).supportsNativeSave, false);
        assert.equal(host.canSaveNative(source, "paired"), false);
        await assert.rejects(
            host.importCompanions([path.join(directory, "bad.test")]),
            /Invalid plugin companion/
        );
    }));

test("host rejects malformed coordinate, metadata, and export responses without losing the opened source", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "contract",
            `import {readFile,writeFile} from 'node:fs/promises';
const state = async file => JSON.parse(await readFile(file, 'utf8'));
export default {
 open: async file => (await state(file)).image,
 readPixel: async file => (await state(file)).pixel,
 readMetadata: async file => (await state(file)).metadata,
 exportNumerical: async (file,output,options) => writeFile(output, JSON.stringify({scaling:options.scaling,compressed:options.compressed,polygon:options.polygon,peakPower:options.peakPower})),
 readSlice: async file => (await state(file)).slice,
 readRegion: async file => (await state(file)).region
};`
        );
        await host.reload();
        const source = path.join(directory, "source.test");
        const image = {
            width: 4,
            height: 4,
            supportsSourcePixels: true,
            supportsSourceSlices: true,
            supportsSourceRegions: true,
            scaling: "real",
            scalingOptions: ["real"]
        };
        const state: Record<string, unknown> = { image };
        const update = async (field: string, value: unknown) => {
            state[field] = value;
            await writeFile(source, JSON.stringify(state));
        };
        await update("image", image);
        await host.open(source, "contract");
        for (const [coordinates, message] of [
            [{}, /invalid pixel coordinates/],
            [Array(17).fill({}), /invalid pixel coordinates/],
            [[{ dimension: "depth" }], /coordinate dimension/],
            [[{ axisId: "Invalid identifier" }], /coordinate identifier/]
        ] as const) {
            await update("pixel", {
                value: 1,
                valueLabel: "Power",
                coordinates
            });
            await assert.rejects(
                host.readPixel(source, "contract", 0, 0),
                message
            );
        }
        await update("pixel", {
            value: null,
            valueLabel: "Unavailable",
            coordinates: [
                {
                    dimension: "row",
                    axisId: "time",
                    label: "Time",
                    unit: "s",
                    value: 1
                }
            ]
        });
        assert.equal(
            (await host.readPixel(source, "contract", 0, 0)).value,
            null
        );
        for (const metadata of [
            null,
            { format: "yaml", content: "data" },
            { format: "text", content: 42 },
            { format: "text", content: "x".repeat(16 * 1024 * 1024 + 1) }
        ]) {
            await update("metadata", metadata);
            await assert.rejects(
                host.rawMetadata(source, "contract"),
                /invalid metadata|16 MB/
            );
        }
        await update("metadata", { format: "json", content: "{}" });
        assert.deepEqual(await host.rawMetadata(source, "contract"), {
            format: "json",
            content: "{}"
        });
        await assert.rejects(
            host.rawMetadata(source, "missing"),
            /unavailable/
        );
        await assert.rejects(
            host.exportNumerical(source, "out.npz", { pluginId: "missing" }),
            /does not support/
        );
        await assert.rejects(
            host.exportNumerical(source, "out.npz", {
                pluginId: "contract",
                scaling: "power"
            }),
            /Scaling is unavailable/
        );
        await assert.rejects(
            host.exportNumerical(source, "out.txt", { pluginId: "contract" }),
            /Choose .npz or .csv/
        );
        await update("region", {
            statistics: {},
            valueLabel: "Power",
            sampleCount: 1,
            sampled: false
        });
        const region = [
            { row: 0, column: 0 },
            { row: 0, column: 3 },
            { row: 3, column: 0 }
        ];
        await assert.rejects(
            host.readRegion(source, "contract", region),
            /invalid region statistics/
        );
        await update("region", {
            statistics: { "50": 2 },
            valueLabel: "Power",
            sampleCount: 2,
            sampled: false,
            histogram: { counts: [1, 1], edges: [0, 1, 2] }
        });
        assert.deepEqual(
            (await host.readRegion(source, "contract", region)).histogram,
            { counts: [1, 1], edges: [0, 1, 2] }
        );
        const output = path.join(directory, "values.npz");
        const polygon = [
            { row: 0, column: 0 },
            { row: 0, column: 3 },
            { row: 3, column: 0 }
        ];
        await host.exportNumerical(source, output, {
            pluginId: "contract",
            scaling: "real",
            compressed: false,
            polygon
        });
        assert.deepEqual(JSON.parse(await readFile(output, "utf8")), {
            scaling: "real",
            compressed: false,
            polygon,
            peakPower: 0
        });
        for (const [axis, message] of [
            [
                {
                    label: "Time",
                    unit: "s",
                    origin: 0,
                    spacing: 1,
                    values: [0, 1]
                },
                /coordinate dimensions/
            ],
            [
                { label: "Time", unit: "s", origin: 1e308, spacing: 1e308 },
                /invalid slice coordinates/
            ]
        ] as const) {
            await update("slice", {
                points: [{ position: 0, value: 1 }],
                positionLabel: "Time",
                valueLabel: "Power",
                positionAxis: axis
            });
            await assert.rejects(
                host.readSlice(source, "contract", "horizontal", 0),
                message
            );
        }
    }));

test("image results validate original sources, coordinate dimensions and bounded importer configuration", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "output",
            `import {readFile} from 'node:fs/promises'; export default {open: async file => JSON.parse(await readFile(file, 'utf8'))};`
        );
        await host.reload();
        const source = path.join(directory, "source.test");
        const axis = { label: "Position", unit: "m", origin: 0, spacing: 1 };
        for (const [result, message] of [
            [{ sourcePath: "relative.npy" }, /original source path/],
            [{ rasterBand: 2, rasterBandCount: 1 }, /band information/],
            [{ sourceSelectorLabel: " " }, /source selector/],
            [
                { rasterBand: 1, rasterBandCount: 2, rasterBandNames: ["one"] },
                /measurement names/
            ],
            [
                { rasterBand: 1, rasterBandCount: 1, rasterBandNames: [""] },
                /measurement names/
            ],
            [
                { media: { kind: "video", mimeType: "video/unknown" } },
                /video media descriptor/
            ],
            [{ productType: "Uppercase Invalid" }, /product type/],

            [{ sourcePath: 1 }, /original source path/],
            [{ sourceConfiguration: null }, /source configuration/],
            [{ sourceConfiguration: [] }, /source configuration/],
            [
                { sourceConfiguration: { data: "x".repeat(65536) } },
                /source configuration/
            ],
            [{ axisOptions: [] }, /axis options/],
            [
                { axes: { row: { ...axis, values: [0, 1] }, column: axis } },
                /axis dimensions/
            ],
            [
                {
                    axes: {
                        row: { ...axis, origin: 1e308, spacing: 1e308 },
                        column: axis
                    }
                },
                /axis dimensions/
            ]
        ] as const) {
            await writeFile(
                source,
                JSON.stringify({ width: 4, height: 4, ...result })
            );
            await assert.rejects(host.open(source, "output"), message);
        }
        await writeFile(
            source,
            JSON.stringify({
                width: 4,
                height: 4,
                sourcePath: path.join(directory, "original.npy"),
                sourceConfiguration: { dataset: "image" },
                axes: { row: axis, column: axis },
                axisOptions: { row: [{ id: "position", axis }] }
            })
        );
        const image = await host.open(source, "output");
        assert.deepEqual(image.sourceConfiguration, { dataset: "image" });
        assert.equal(image.axisOptions?.row?.[0]?.id, "position");
    }));

test("metadata interpretation isolates malformed schemas, invalid numeric ranges and prior errors", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "a-no-interpreter",
            "export default {open() {return {}}};"
        );
        await plugin(
            directory,
            "b-interpreter",
            "export default {open() {return {}}, interpretMetadataAxes(data) {return data;}};"
        );
        await host.reload();
        const image = { width: 4, height: 4, name: "Image" };
        const axis = { label: "Position", unit: "m", origin: 0, spacing: 1 };
        const prior = {
            path: "/invalid.json",
            name: "invalid",
            error: "Invalid JSON"
        };
        assert.deepEqual(await host.interpretMetadata([prior], image), [prior]);
        for (const [data, error] of [
            [
                {
                    axes: { row: axis, column: axis },
                    schema: 1,
                    automatic: true
                },
                /Invalid metadata axis interpretation/
            ],
            [
                {
                    axes: {
                        row: { ...axis, origin: 1e308, spacing: 1e308 },
                        column: axis
                    },
                    schema: "Grid",
                    automatic: true
                },
                /numeric range/
            ]
        ] as const) {
            const [result] = await host.interpretMetadata(
                [{ path: "/metadata.json", name: "Metadata", data }],
                image
            );
            assert.match(result!.axesError!, error);
        }
    }));

test("plugin UI access is restricted to registered owners and contained files", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "ui-owner",
            "export default { open() { return { width: 1, height: 1 }; } };"
        );
        await writeFile(
            path.join(directory, "ui-owner/options.html"),
            "<p>Reader options</p>"
        );
        await host.reload();
        assert.equal(
            await host.readUI("ui-owner", "options.html"),
            "<p>Reader options</p>"
        );
        await assert.rejects(
            host.readUI("unknown", "options.html"),
            /Unknown plugin UI owner/
        );
        await assert.rejects(
            host.readUI("ui-owner", "../outside.html"),
            /Invalid plugin UI/
        );
    }));

test("invalid saved settings are reported and malformed drafts cannot overwrite them", () =>
    fixture(async (directory, host) => {
        await writeFile(
            path.join(directory, ".settings.json"),
            JSON.stringify({ version: 1, plugins: [] })
        );
        const state = await host.reload();
        assert.ok(
            state.errors.some(error =>
                error.includes("Invalid plugin settings file")
            )
        );
        for (const value of [null, [], "invalid"]) {
            await assert.rejects(
                host.saveSettings(value),
                /Invalid plugin settings draft/
            );
        }
        assert.deepEqual(
            JSON.parse(
                await readFile(path.join(directory, ".settings.json"), "utf8")
            ),
            { version: 1, plugins: [] }
        );
    }));

test("source color scales reopen the chosen band with validated limits", () =>
    fixture(async (directory, host) => {
        await plugin(
            directory,
            "color-source",
            `export default {
            open(file, parameters, scaling, colorScale) {
                return { width: 4, height: 3, supportsSourceColorScale: true, rasterBand: parameters.rasterBand ?? 1, rasterBandCount: 2,
                    metadata: { minimum: colorScale?.minimum ?? -1, maximum: colorScale?.maximum ?? -1 } };
            }
        };`
        );
        await host.reload();
        await host.open("source.test", "color-source", undefined, undefined, 2);
        const result = await host.colorScale(
            "source.test",
            "color-source",
            { minimum: 5, maximum: 20, colors: ["#000000", "#ffffff"] },
            undefined,
            2
        );
        assert.equal(result.rasterBand, 2);
        assert.equal(result.metadata?.minimum, 5);
        assert.equal(result.metadata?.maximum, 20);
        await assert.rejects(
            host.colorScale(
                "source.test",
                "color-source",
                { minimum: 20, maximum: 5, colors: ["#000000", "#ffffff"] },
                undefined,
                2
            ),
            /minimum below maximum/
        );
    }));
