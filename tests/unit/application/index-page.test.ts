import { mount, flushPromises } from "@vue/test-utils";
// @vitest-environment jsdom
/* oxlint-disable typescript/unbound-method -- Assertions inspect mocked IPC methods without invoking them. */
import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { activeWorkspace } from "../../../src/composables/useWorkspace.ts";
import type { ImageAPI } from "../../../src/types/image.ts";
import type { WorkspaceAPI } from "../../../src/types/workspace-document.ts";
import type { VueWrapper } from "@vue/test-utils";
import type { Mocked } from "vitest";
import type { Component } from "vue";

const workspace = vi.hoisted(() => ({
    add: vi.fn(() => 1),
    complete: vi.fn(),
    fail: vi.fn(),
    hydrate: vi.fn(),
    snapshot: vi.fn(() => []),
    toggleMetadata: vi.fn(),
    toggleStatistics: vi.fn(),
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

vi.mock("../../../src/components/workspace/ImageWorkspace.vue", () => ({
    default: defineComponent({
        name: "ImageWorkspace",

        /**
         * Install isolated desktop API mocks for the page test.
         *
         * @param _ - Unused mock component props.
         * @param context - Vue setup context exposing the workspace test
         * double.
         * @returns Installed isolated desktop API mocks for the page test.
         */
        setup(_, context) {
            context.expose(workspace);

            return () => h("div", "Workspace");
        }
    })
}));
import IndexPage from "../../../src/pages/IndexPage.vue";

let wrapper: VueWrapper<InstanceType<typeof IndexPage>> | undefined;
let flush: () => void;
let workspaceMock: Mocked<WorkspaceAPI>;
let imagesMock: Mocked<ImageAPI>;
const workspaceInfo = { name: "Test", path: "/test.nova", tables: [] };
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
    activeWorkspace.value = null;
    imagesMock = {
        onDataImportRequest: vi.fn(() => () => {}),
        inspectDataImport: vi.fn(),
        answerDataImport: vi.fn(),
        rawMetadata: vi.fn(),
        savePluginSettings: vi.fn(),
        browsePluginSetting: vi.fn(),
        edit: vi.fn(),
        editorSource: vi.fn(),
        transform: vi.fn(),
        selectBand: vi.fn(),
        save: vi.fn(),
        exportNumerical: vi.fn(),
        cancelNumericalExport: vi.fn(),
        cancelRibbonAction: vi.fn(async () => true),
        colorScale: vi.fn(),
        crop: vi.fn(),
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
        openPluginsDirectory: vi.fn<ImageAPI["openPluginsDirectory"]>(
            async () => {}
        ),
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
        commandActionConfiguration: vi.fn(),
        previewActionConfiguration: vi.fn(async () => ({ summary: "Ready" })),
        executeRibbonAction: vi.fn(async () => ({}))
    };
    workspaceMock = {
        restoreLast: vi.fn<WorkspaceAPI["restoreLast"]>(async () => null),
        saveWorkspace: vi.fn(async () => {}),
        save: vi.fn(async () => workspaceInfo),
        onIdentityChanged: vi.fn(() => vi.fn()),
        onFlushRequested: vi.fn<WorkspaceAPI["onFlushRequested"]>(callback => {
            flush = callback;

            return vi.fn();
        }),
        confirmClose: vi.fn(async () => {}),
        create: vi.fn(async () => workspaceInfo),
        open: vi.fn(async () => workspaceInfo),
        loadImages: vi.fn<WorkspaceAPI["loadImages"]>(async () => {}),
        readTable: vi.fn(async () => ({
            columns: [],
            rows: [],
            hasMore: false
        }))
    };
    window.workspace = workspaceMock;
    window.images = imagesMock;
});
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    activeWorkspace.value = null;
    delete window.images;
    delete window.help;
    Reflect.deleteProperty(window, "workspace");
});

/**
 * Mount the workspace page with stubbed workspace and Quasar controls.
 *
 * @returns Mount the workspace page with stubbed workspace and Quasar
 * controls.
 */
async function page() {
    wrapper = mount(IndexPage, { global: { stubs } });
    await flushPromises();

    return wrapper;
}

/**
 * Click the named ribbon control and flush asynchronous Vue work.
 *
 * @param label - Human-readable label displayed without interpreting it as
 * markup.
 */
async function click(label: string) {
    await wrapper!
        .findAll("button")
        .find(button => button.text() === label)!
        .trigger("click");
    await flushPromises();
}

test("restored image updates complete or fail the saved widgets", async () => {
    workspaceMock.restoreLast.mockResolvedValue({
        ...workspaceInfo,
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
    workspaceMock.loadImages.mockImplementation(async callback => {
        callback({ id: 1, image });
        callback({ id: 2 });
    });
    await page();
    expect(workspace.hydrate).toHaveBeenCalled();
    expect(workspace.complete).toHaveBeenCalledWith(1, image);
    expect(workspace.fail).toHaveBeenCalledWith(2, "Unable to restore image.");
    flush();
    await flushPromises();
    expect(workspaceMock.confirmClose).toHaveBeenCalledOnce();
});

test("image opening handles plugins that return directly or announce loading first", async () => {
    await page();
    await click("New");
    await click("Open");
    expect(workspaceMock.open).toHaveBeenCalledOnce();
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
    workspaceMock.create.mockResolvedValueOnce({
        name: "Untitled workspace",
        path: null,
        tables: []
    });
    await click("New");
    expect(activeWorkspace.value?.path).toBeNull();
});

test("missing desktop APIs provide actionable errors", async () => {
    delete window.images;
    Reflect.deleteProperty(window, "workspace");
    await page();
    await click("New");
    expect(wrapper!.text()).toContain(
        "Use the Nova Imagery desktop app to create workspaces"
    );
    await click("Open");
    expect(wrapper!.text()).toContain(
        "Open workspaces in the Nova Imagery desktop app"
    );
});

test("unknown error values have readable plugin and session error messages", async () => {
    imagesMock.plugins.mockRejectedValue("plugins failed");
    workspaceMock.restoreLast.mockRejectedValue("restore failed");
    await page();
    expect(wrapper!.text()).toContain("Unable to restore workspace.");
    workspaceMock.create.mockRejectedValue("create failed");
    await click("New");
    expect(wrapper!.text()).toContain("Unable to create workspace.");
    workspaceMock.open.mockRejectedValue("open failed");
    await click("Open");
    expect(wrapper!.text()).toContain("Unable to open workspace.");
});

test("failed saves keep work open and prevent confirming application shutdown", async () => {
    workspaceMock.restoreLast.mockResolvedValue(workspaceInfo);
    await page();
    workspaceMock.saveWorkspace.mockRejectedValue("disk full");
    flush();
    await flushPromises();
    expect(workspaceMock.confirmClose).not.toHaveBeenCalled();
    expect(wrapper!.text()).toContain("Unable to save before closing");
    await click("New");
    expect(workspaceMock.create).not.toHaveBeenCalled();
    expect(activeWorkspace.value).toEqual(workspaceInfo);
});

/**
 * Dispatch a native-style file drop into the page test.
 *
 * @param names - Names used by drop.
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

test("file drops open the workspace first and then each image without dialogs", async () => {
    await page();
    await drop("first.test", "workspace.NOVA", "second.test");
    expect(workspaceMock.open).toHaveBeenCalledWith("workspace.NOVA");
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

test("drops explain the missing workspace and reject multiple workspaces", async () => {
    await page();
    await drop("image.test");
    expect(wrapper!.text()).toContain(
        "Open or create a workspace before opening images."
    );
    expect(imagesMock.open).not.toHaveBeenCalled();
    await drop("a.nova", "b.nova");
    expect(wrapper!.text()).toContain("Drop one workspace at a time.");
    expect(workspaceMock.open).not.toHaveBeenCalled();
    await drop("a.nova");
    expect(workspaceMock.open).toHaveBeenCalledWith("a.nova");
});

test("image drops keep the existing loading and failure behavior", async () => {
    workspaceMock.restoreLast.mockResolvedValue(workspaceInfo);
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
    expect(workspaceMock.open).not.toHaveBeenCalled();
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
        tabLabel: "SICD"
    });
    await flushPromises();
    expect(
        wrapper!
            .findAllComponents({ name: "QTab" })
            .map(tab => tab.props("label"))
    ).not.toContain("SICD");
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
    expect(labels()).not.toContain("Form SICD");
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

test("toolbar operations dispatch to the workspace without community formation actions", async () => {
    await page();
    const ribbon = wrapper!.getComponent({ name: "WorkspaceRibbon" });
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
    const ribbon = wrapper!.getComponent({ name: "WorkspaceRibbon" });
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

test("file drops advertise copy semantics and stop after a workspace fails to open", async () => {
    await page();
    const transfer = {
        dropEffect: "",
        files: [new File([""], "scene.nova"), new File([""], "image.test")]
    };
    const drag = new Event("dragover", { cancelable: true });
    Object.defineProperty(drag, "dataTransfer", { value: transfer });
    window.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe("copy");
    window.dispatchEvent(new Event("drop", { cancelable: true }));
    workspaceMock.open.mockRejectedValueOnce(new Error("Corrupt workspace"));
    const drop = new Event("drop", { cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    window.dispatchEvent(drop);
    await flushPromises();
    expect(wrapper!.text()).toContain("Corrupt workspace");
    expect(imagesMock.importFiles).not.toHaveBeenCalled();
});

test("page guards ignore image actions without a workspace and report unavailable desktop APIs", async () => {
    await page();
    const ribbon = wrapper!.getComponent({ name: "WorkspaceRibbon" });
    wrapper!.getComponent({ name: "ImageWorkspace" }).vm.$emit("change", []);
    ribbon.vm.$emit("openImage");
    await flushPromises();
    expect(imagesMock.importFiles).not.toHaveBeenCalled();
    expect(workspaceMock.saveWorkspace).not.toHaveBeenCalled();
    await click("New");
    delete window.images;
    ribbon.vm.$emit("pluginAction", "test", "export");
    ribbon.vm.$emit("openImage");
    await flushPromises();
    expect(wrapper!.text()).toContain("desktop");
});

test("failed startup restoration and invalid native file paths stay recoverable", async () => {
    workspaceMock.restoreLast.mockRejectedValueOnce("missing database");
    await page();
    expect(wrapper!.text()).toContain("Unable to restore workspace.");
    imagesMock.pathForFile.mockReturnValueOnce("");
    const event = new Event("drop", { cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
        value: { files: [new File([""], "scene.test")] }
    });
    window.dispatchEvent(event);
    await flushPromises();
    expect(wrapper!.text()).toContain("Unable to read dropped file paths.");
    expect(workspaceMock.open).not.toHaveBeenCalled();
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
    expect(wrapper!.text()).toContain(
        "Open Help in the Nova Imagery desktop app."
    );
});

test("Save Workspace persists untitled layouts before assigning a filename and keeps the same windows", async () => {
    const untitled = {
        name: "Untitled workspace",
        path: null,
        tables: [],
        documentId: "session"
    };
    workspaceMock.restoreLast.mockResolvedValue(untitled);
    workspaceMock.save
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...workspaceInfo, documentId: "session" });
    await page();
    const hydrateCount = workspace.hydrate.mock.calls.length;
    await click("Save");
    expect(activeWorkspace.value).toEqual(untitled);
    expect(workspaceMock.saveWorkspace).toHaveBeenLastCalledWith(
        null,
        [],
        "session"
    );
    await click("Save");
    expect(workspaceMock.save).toHaveBeenLastCalledWith("session");
    expect(activeWorkspace.value?.path).toBe("/test.nova");
    expect(workspace.hydrate).toHaveBeenCalledTimes(hydrateCount);
    workspaceMock.save.mockRejectedValueOnce(
        new Error("Destination unavailable")
    );
    await click("Save");
    expect(wrapper!.text()).toContain("Destination unavailable");
});

test("native save prompts update workspace identity without rehydrating image windows", async () => {
    workspaceMock.restoreLast.mockResolvedValue({
        name: "Untitled workspace",
        path: null,
        tables: []
    });
    await page();
    const hydrateCount = workspace.hydrate.mock.calls.length;
    workspaceMock.onIdentityChanged.mock.calls[0]![0](workspaceInfo);
    await flushPromises();
    expect(activeWorkspace.value).toEqual(workspaceInfo);
    expect(workspace.hydrate).toHaveBeenCalledTimes(hydrateCount);
    workspaceMock.create.mockResolvedValueOnce(null);
    await click("New");
    expect(activeWorkspace.value).toEqual(workspaceInfo);
});

test("failed session restoration leaves a fresh workspace ready while retaining the error", async () => {
    workspaceMock.restoreLast.mockRejectedValueOnce(
        new Error("Previous file is missing")
    );
    workspaceMock.create.mockResolvedValueOnce({
        name: "Untitled workspace",
        path: null,
        tables: []
    });
    await page();
    expect(activeWorkspace.value?.name).toBe("Untitled workspace");
    expect(wrapper!.text()).toContain("Previous file is missing");
    expect(workspaceMock.create).toHaveBeenCalledOnce();
});
