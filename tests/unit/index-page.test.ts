// @vitest-environment jsdom
/* oxlint-disable typescript/unbound-method -- Assertions inspect mocked IPC methods without invoking them. */
import { test, expect, vi, beforeEach, afterEach } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import type { Component } from "vue";
import type { Mocked } from "vitest";
import type { ImageAPI } from "../../src/types/image.ts";
import type { ScenarioAPI } from "../../src/types/scenario.ts";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { activeScenario } from "../../src/composables/useScenario.ts";

const workspace = vi.hoisted(() => ({
    add: vi.fn(() => 1),
    complete: vi.fn(),
    fail: vi.fn(),
    hydrate: vi.fn(),
    snapshot: vi.fn(() => []),
    toggleMetadata: vi.fn(),
    toggleStatistics: vi.fn(),
    formSicd: vi.fn(async () => {}),
    createSidd: vi.fn(async () => {}),
    openColorScale: vi.fn(),
    saveImage: vi.fn(),
    toggleAxes: vi.fn(),
    togglePixelValues: vi.fn(),
    toggleCrop: vi.fn(),
    togglePolygon: vi.fn(),
    clearRegion: vi.fn(),
    toggleSlice: vi.fn(),
    attachMetadata: vi.fn(),
    setScaling: vi.fn()
}));

vi.mock("../../src/components/workspace/ImageWorkspace.vue", () => ({
    default: defineComponent({
        name: "ImageWorkspace",

        /**
         * Install isolated desktop API mocks for the page test.
         */
        setup(_, { expose }) {
            expose(workspace);

            return () => h("div", "Workspace");
        }
    })
}));
import IndexPage from "../../src/pages/IndexPage.vue";

let wrapper: VueWrapper<InstanceType<typeof IndexPage>> | undefined;
let flush: () => void;
let scenarioMock: Mocked<ScenarioAPI>;
let imagesMock: Mocked<ImageAPI>;
const scenario = { name: "Test", path: "/test.scenario", tables: [] };
const image = {
    name: "image",
    path: "/image",
    pluginId: "test",
    pluginName: "Test"
};
const container = { template: "<div><slot /></div>" };
const stubs: Record<string, Component> = Object.fromEntries(
    [
        "QPage",
        "QTabs",
        "QTab",
        "QSeparator",
        "QLinearProgress",
        "QCard",
        "QCardSection",
        "QCardActions",
        "QBanner"
    ].map(name => [name, container])
);

stubs.QTabs = {
    name: "QTabs",
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template: "<div><slot /></div>"
};
stubs.QTab = {
    name: "QTab",
    props: ["name", "label"],
    template: "<span>{{ label }}</span>"
};
stubs.QBtn = {
    props: ["label", "disable"],
    emits: ["click"],
    template:
        '<button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>'
};
stubs.QDialog = {
    name: "QDialog",
    props: ["modelValue"],
    template: '<div v-if="modelValue"><slot /></div>'
};
stubs.QBanner = { template: '<div><slot /><slot name="action" /></div>' };
beforeEach(() => {
    vi.clearAllMocks();
    activeScenario.value = null;
    imagesMock = {
        edit: vi.fn(),
        editorSource: vi.fn(),
        transform: vi.fn(),
        selectBand: vi.fn(),
        save: vi.fn(),
        exportNumerical: vi.fn(),
        cancelNumericalExport: vi.fn(),
        colorScale: vi.fn(),
        crop: vi.fn(),
        createSidd: vi.fn(),
        formSicd: vi.fn(),
        region: vi.fn(),
        attachMetadata: vi.fn(),
        importFiles: vi.fn(async (onUpdate, paths) => {
            const selected = Array.isArray(paths) ? paths : [paths];

            for (const [index, file] of selected.entries()) {
                const image = await imagesMock.open(image => {
                    onUpdate({ key: String(index), status: "loading", image });
                }, file);

                if (image) {
                    onUpdate({ key: String(index), status: "ready", image });
                }
            }

            return { errors: [] };
        }),
        pixel: vi.fn(),
        rescale: vi.fn(),
        pathForFile: vi.fn(file => file.name),
        slice: vi.fn(),
        plugins: vi.fn<ImageAPI["plugins"]>(async () => ({
            directory: "/plugins",
            plugins: [
                {
                    apiVersion: 1,
                    id: "test",
                    name: "Test",
                    main: "index.ts",
                    extensions: ["test"]
                }
            ],
            errors: []
        })),
        open: vi.fn<ImageAPI["open"]>(async () => image),
        executeRibbonAction: vi.fn(async () => ({}))
    };
    scenarioMock = {
        restoreLast: vi.fn<ScenarioAPI["restoreLast"]>(async () => null),
        saveWorkspace: vi.fn(async () => {}),
        onFlushRequested: vi.fn<ScenarioAPI["onFlushRequested"]>(callback => {
            flush = callback;

            return vi.fn();
        }),
        confirmClose: vi.fn(async () => {}),
        create: vi.fn(async () => scenario),
        open: vi.fn(async () => scenario),
        close: vi.fn(async () => {}),
        loadImages: vi.fn<ScenarioAPI["loadImages"]>(async () => {}),
        readTable: vi.fn(async () => ({
            columns: [],
            rows: [],
            hasMore: false
        }))
    };
    window.scenario = scenarioMock;
    window.images = imagesMock;
});
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    activeScenario.value = null;
    delete window.images;
    delete window.help;
    Reflect.deleteProperty(window, "scenario");
});

/**
 * Mount the scenario page with stubbed workspace and Quasar controls.
 */
async function page() {
    wrapper = mount(IndexPage, { global: { stubs } });
    await flushPromises();

    return wrapper;
}

/**
 * Click the named ribbon control and flush asynchronous Vue work.
 */
async function click(label: string) {
    await wrapper!
        .findAll("button")
        .find(button => button.text() === label)!
        .trigger("click");
    await flushPromises();
}

test("restored image updates complete or fail the saved widgets", async () => {
    scenarioMock.restoreLast.mockResolvedValue({
        ...scenario,
        workspace: [
            {
                id: 1,
                loading: true,
                image,
                path: image.path,
                pluginId: image.pluginId,
                rect: { x: 0, y: 0, width: 520, height: 360 },
                z: 1,
                minimized: false,
                maximized: false
            }
        ]
    });
    scenarioMock.loadImages.mockImplementation(async callback => {
        callback({ id: 1, image });
        callback({ id: 2 });
    });
    await page();
    expect(workspace.hydrate).toHaveBeenCalled();
    expect(workspace.complete).toHaveBeenCalledWith(1, image);
    expect(workspace.fail).toHaveBeenCalledWith(2, "Unable to restore image.");
    flush();
    await flushPromises();
    expect(scenarioMock.confirmClose).toHaveBeenCalledOnce();
});

test("image opening handles plugins that return directly or announce loading first", async () => {
    await page();
    await click("New");
    await click("Open");
    expect(scenarioMock.open).toHaveBeenCalledOnce();
    await wrapper!.get('[aria-label="Add Image"]').trigger("click");
    await flushPromises();
    expect(workspace.add).toHaveBeenCalledWith(image);
    imagesMock.open.mockImplementation(async callback => {
        callback?.(image);

        return image;
    });
    await wrapper!.get('[aria-label="Add Image"]').trigger("click");
    await flushPromises();
    expect(workspace.complete).toHaveBeenCalledWith(1, image);
    imagesMock.open.mockImplementation(async callback => {
        callback?.(image);

        throw "decode failed";
    });
    await wrapper!.get('[aria-label="Add Image"]').trigger("click");
    await flushPromises();
    expect(workspace.fail).toHaveBeenCalledWith(1, "Unable to open image.");
    await click("Close");
    expect(activeScenario.value).toBeNull();
});

test("missing desktop APIs provide actionable errors", async () => {
    delete window.images;
    Reflect.deleteProperty(window, "scenario");
    await page();
    await click("New");
    expect(wrapper!.text()).toContain(
        "Use the Nova desktop app to create scenarios"
    );
    await click("Open");
    expect(wrapper!.text()).toContain("Open scenarios in the Nova desktop app");
});

test("unknown error values have readable plugin and session error messages", async () => {
    imagesMock.plugins.mockRejectedValue("plugins failed");
    scenarioMock.restoreLast.mockRejectedValue("restore failed");
    await page();
    expect(wrapper!.text()).toContain("Unable to restore scenario.");
    scenarioMock.create.mockRejectedValue("create failed");
    await click("New");
    expect(wrapper!.text()).toContain("Unable to create scenario.");
    scenarioMock.open.mockRejectedValue("open failed");
    await click("Open");
    expect(wrapper!.text()).toContain("Unable to open scenario.");
});

test("failed saves keep work open and prevent confirming application shutdown", async () => {
    scenarioMock.restoreLast.mockResolvedValue(scenario);
    await page();
    scenarioMock.saveWorkspace.mockRejectedValue("disk full");
    flush();
    await flushPromises();
    expect(scenarioMock.confirmClose).not.toHaveBeenCalled();
    expect(wrapper!.text()).toContain("Unable to save before closing");
    await click("Close");
    expect(scenarioMock.close).not.toHaveBeenCalled();
    expect(activeScenario.value).toEqual(scenario);
});

/**
 * Dispatch a native-style file drop into the page test.
 */
async function drop(...names: string[]) {
    const event = new Event("drop", { cancelable: true });

    Object.defineProperty(event, "dataTransfer", {
        value: { files: names.map(name => new File([""], name)) }
    });
    window.dispatchEvent(event);
    await flushPromises();
    expect(event.defaultPrevented).toBe(true);
}

test("file drops open the scenario first and then each image without dialogs", async () => {
    await page();
    await drop("first.test", "workspace.SCENARIO", "second.test");
    expect(scenarioMock.open).toHaveBeenCalledWith("workspace.SCENARIO");
    expect(imagesMock.open).toHaveBeenNthCalledWith(
        1,
        expect.any(Function),
        "first.test"
    );
    expect(imagesMock.open).toHaveBeenNthCalledWith(
        2,
        expect.any(Function),
        "second.test"
    );
    expect(workspace.add).toHaveBeenCalledTimes(2);
});

test("drops explain the missing scenario and reject multiple scenarios", async () => {
    await page();
    await drop("image.test");
    expect(wrapper!.text()).toContain(
        "Open or create a scenario before opening images."
    );
    expect(imagesMock.open).not.toHaveBeenCalled();
    await drop("a.scenario", "b.scenario");
    expect(wrapper!.text()).toContain("Drop one scenario at a time.");
    expect(scenarioMock.open).not.toHaveBeenCalled();
    await drop("a.scenario");
    expect(scenarioMock.open).toHaveBeenCalledWith("a.scenario");
});

test("image drops keep the existing loading and failure behavior", async () => {
    scenarioMock.restoreLast.mockResolvedValue(scenario);
    imagesMock.open.mockImplementation(async onLoading => {
        onLoading?.(image);

        throw new Error("Unable to decode dropped image");
    });
    await page();
    await drop("broken.test");
    expect(workspace.add).toHaveBeenCalledWith(image, true);
    expect(workspace.fail).toHaveBeenCalledWith(
        1,
        "Unable to decode dropped image"
    );
    wrapper!.unmount();
    wrapper = undefined;
    window.dispatchEvent(new Event("drop"));
    expect(scenarioMock.open).not.toHaveBeenCalled();
});

test("contextual image tabs organize View, Edit, and Analysis controls", async () => {
    await page();

    const labels = () =>
        wrapper!.findAll("button").map(button => button.text());

    expect(labels()).not.toContain("Metadata");
    expect(labels()).not.toContain("Slice");
    expect(labels()).not.toContain("Statistics");

    const workspaceComponent = wrapper!.getComponent({
        name: "ImageWorkspace"
    });

    workspaceComponent.vm.$emit("imageContextChange", {
        available: true,
        scientific: true,
        tabLabel: "SICD",
        canCreateSidd: true
    });
    await flushPromises();
    expect(wrapper!.text()).toContain("SICD");
    wrapper!
        .getComponent({ name: "QTabs" })
        .vm.$emit("update:modelValue", "image-tools");
    await flushPromises();
    expect(
        wrapper!.get('[aria-labelledby="data-group-label"]').text()
    ).toContain("Attach Metadata");
    expect(
        wrapper!.get('[aria-labelledby="edit-group-label"]').text()
    ).toContain("Scaling");
    expect(labels()).not.toContain("Slice");
    expect(labels()).not.toContain("Statistics");
    for (const label of ["Metadata", "Axes", "Pixel Values"]) {
        expect(
            wrapper!.get('[aria-labelledby="view-group-label"]').text()
        ).toContain(label);
    }
    expect(
        wrapper!.get('[aria-labelledby="edit-group-label"]').text()
    ).toContain("Crop");
    expect(labels()).not.toContain("Create SIDD");
    wrapper!
        .getComponent({ name: "QTabs" })
        .vm.$emit("update:modelValue", "analysis-tools");
    await flushPromises();
    for (const label of ["Polygon", "Polygons", "Clear Region"]) {
        expect(
            wrapper!.get('[aria-labelledby="regions-group-label"]').text()
        ).toContain(label);
    }
    for (const label of ["Slice", "Measure"]) {
        expect(
            wrapper!.get('[aria-labelledby="explore-group-label"]').text()
        ).toContain(label);
    }
    for (const label of ["Statistics", "Histogram"]) {
        expect(
            wrapper!.get('[aria-labelledby="statistics-group-label"]').text()
        ).toContain(label);
    }
    expect(labels()).toContain("Zoom In");
    expect(labels()).not.toContain("Metadata");
    wrapper!
        .getComponent({ name: "QTabs" })
        .vm.$emit("update:modelValue", "family-tools");
    await flushPromises();
    expect(labels()).toContain("Create SIDD");
    expect(labels()).not.toContain("Form SICD");
    expect(labels()).not.toContain("Metadata");
    workspaceComponent.vm.$emit("imageContextChange", {
        available: true,
        scientific: true,
        tabLabel: "CPHD",
        canFormSicd: true
    });
    await flushPromises();
    expect(wrapper!.text()).toContain("CPHD");
    expect(labels()).toContain("Form SICD");
    expect(labels()).not.toContain("Create SIDD");
    workspaceComponent.vm.$emit("imageContextChange", {
        available: true,
        scientific: false
    });
    await flushPromises();
    expect(wrapper!.text()).not.toContain("SICD");
    expect(
        wrapper!
            .findAllComponents({ name: "QTab" })
            .some(tab => tab.props("label") === "Image")
    ).toBe(true);
    workspaceComponent.vm.$emit("imageContextChange", {
        available: false,
        scientific: false
    });
    await flushPromises();
    expect(labels()).not.toContain("Metadata");
    expect(labels()).not.toContain("Slice");
    expect(labels()).not.toContain("Statistics");
});

test("scientific actions serialize processing and dispatch toolbar operations to the workspace", async () => {
    await page();
    const ribbon = wrapper!.getComponent({ name: "ScenarioRibbon" });
    const workspaceComponent = wrapper!.getComponent({
        name: "ImageWorkspace"
    });
    ribbon.vm.$emit("formSicd");
    ribbon.vm.$emit("createSidd");
    await flushPromises();
    expect(workspace.formSicd).not.toHaveBeenCalled();
    workspaceComponent.vm.$emit("imageContextChange", {
        available: true,
        scientific: true,
        tabLabel: "SICD",
        canFormSicd: true,
        canCreateSidd: true
    });
    await flushPromises();
    let finish!: () => void;
    workspace.formSicd.mockImplementationOnce(
        () =>
            new Promise<void>(resolve => {
                finish = resolve;
            })
    );
    ribbon.vm.$emit("formSicd");
    ribbon.vm.$emit("createSidd");
    await flushPromises();
    expect(workspace.formSicd).toHaveBeenCalledOnce();
    expect(workspace.createSidd).not.toHaveBeenCalled();
    ribbon.vm.$emit("pluginAction", "test", "export");
    const drag = new Event("dragover", { cancelable: true });
    const transfer = { dropEffect: "", files: [new File([""], "image.test")] };
    Object.defineProperty(drag, "dataTransfer", { value: transfer });
    window.dispatchEvent(drag);
    expect(transfer.dropEffect).toBe("none");
    const drop = new Event("drop", { cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    window.dispatchEvent(drop);
    await flushPromises();
    expect(imagesMock.executeRibbonAction).not.toHaveBeenCalled();
    expect(imagesMock.importFiles).not.toHaveBeenCalled();
    finish();
    await flushPromises();
    ribbon.vm.$emit("createSidd");
    await flushPromises();
    expect(workspace.createSidd).toHaveBeenCalledOnce();
    for (const [event, callback] of [
        ["colorScale", workspace.openColorScale],
        ["saveImage", workspace.saveImage],
        ["axes", workspace.toggleAxes],
        ["pixelValues", workspace.togglePixelValues],
        ["statistics", workspace.toggleStatistics],
        ["crop", workspace.toggleCrop],
        ["polygon", workspace.togglePolygon],
        ["clearRegion", workspace.clearRegion],
        ["slice", workspace.toggleSlice],
        ["attachMetadata", workspace.attachMetadata]
    ] as const) {
        ribbon.vm.$emit(event);
        expect(callback).toHaveBeenCalledOnce();
    }
    ribbon.vm.$emit("scaling", "real");
    expect(workspace.setScaling).toHaveBeenCalledWith("real");
});

test("plugin action messages can be dismissed and action errors have readable fallbacks", async () => {
    await page();
    const ribbon = wrapper!.getComponent({ name: "ScenarioRibbon" });
    imagesMock.executeRibbonAction.mockResolvedValueOnce({
        message: "Product exported"
    });
    ribbon.vm.$emit("pluginAction", "test", "export");
    await flushPromises();
    expect(wrapper!.text()).toContain("Product exported");
    wrapper!
        .findAllComponents({ name: "QDialog" })
        .find(dialog => dialog.props("modelValue"))!
        .vm.$emit("update:modelValue", false);
    await flushPromises();
    expect(wrapper!.text()).not.toContain("Product exported");
    ribbon.vm.$emit("pluginAction", "test", "export");
    imagesMock.executeRibbonAction.mockResolvedValueOnce({
        message: "Product exported"
    });
    await flushPromises();
    await click("OK");
    expect(wrapper!.text()).not.toContain("Product exported");
    imagesMock.executeRibbonAction.mockRejectedValueOnce("offline");
    ribbon.vm.$emit("pluginAction", "test", "export");
    await flushPromises();
    expect(wrapper!.text()).toContain("Plugin action failed.");
});

test("missing decoder notices and metadata errors can be dismissed", async () => {
    imagesMock.plugins.mockResolvedValueOnce({
        directory: "/plugins",
        plugins: [],
        errors: ["Broken decoder"]
    });
    await page();
    expect(wrapper!.text()).toContain("Install an image plugin");
    expect(wrapper!.text()).toContain("Broken decoder");
    await wrapper!.get('[aria-label="Dismiss plugin notice"]').trigger("click");
    expect(wrapper!.text()).not.toContain("Broken decoder");
    wrapper!
        .getComponent({ name: "ImageWorkspace" })
        .vm.$emit("metadataError", "Invalid JSON");
    await flushPromises();
    expect(wrapper!.text()).toContain("Invalid JSON");
});

test("file drops advertise copy semantics and stop after a scenario fails to open", async () => {
    await page();
    const transfer = {
        dropEffect: "",
        files: [new File([""], "scene.scenario"), new File([""], "image.test")]
    };
    const drag = new Event("dragover", { cancelable: true });
    Object.defineProperty(drag, "dataTransfer", { value: transfer });
    window.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe("copy");
    window.dispatchEvent(new Event("drop", { cancelable: true }));
    scenarioMock.open.mockRejectedValueOnce(new Error("Corrupt scenario"));
    const drop = new Event("drop", { cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    window.dispatchEvent(drop);
    await flushPromises();
    expect(wrapper!.text()).toContain("Corrupt scenario");
    expect(imagesMock.importFiles).not.toHaveBeenCalled();
});

test("page guards ignore image actions without a scenario and report unavailable desktop APIs", async () => {
    await page();
    const ribbon = wrapper!.getComponent({ name: "ScenarioRibbon" });
    wrapper!.getComponent({ name: "ImageWorkspace" }).vm.$emit("change", []);
    ribbon.vm.$emit("openImage");
    await flushPromises();
    expect(imagesMock.importFiles).not.toHaveBeenCalled();
    expect(scenarioMock.saveWorkspace).not.toHaveBeenCalled();
    await click("New");
    delete window.images;
    ribbon.vm.$emit("pluginAction", "test", "export");
    ribbon.vm.$emit("openImage");
    await flushPromises();
    expect(wrapper!.text()).toContain("desktop");
});

test("failed startup restoration and invalid native file paths stay recoverable", async () => {
    scenarioMock.restoreLast.mockRejectedValueOnce("missing database");
    await page();
    expect(wrapper!.text()).toContain("Unable to restore scenario.");
    imagesMock.pathForFile.mockReturnValueOnce("");
    const event = new Event("drop", { cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
        value: { files: [new File([""], "scene.test")] }
    });
    window.dispatchEvent(event);
    await flushPromises();
    expect(wrapper!.text()).toContain("Unable to read dropped file paths.");
    expect(scenarioMock.open).not.toHaveBeenCalled();
});

test("Help opens the desktop manual and surfaces opening failures", async () => {
    await page();
    const open = vi.fn(async () => {});
    window.help = { open };
    await click("Help");
    expect(open).toHaveBeenCalledOnce();
    open.mockRejectedValueOnce(new Error("Manual files are missing"));
    await click("Help");
    expect(wrapper!.text()).toContain("Manual files are missing");
    open.mockRejectedValueOnce("failed");
    await click("Help");
    expect(wrapper!.text()).toContain("Unable to open the user manual.");
    delete window.help;
    await click("Help");
    expect(wrapper!.text()).toContain("Open Help in the Nova desktop app.");
});
