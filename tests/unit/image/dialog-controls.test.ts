// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import NamedPolygonsDialog from "../../../src/components/image/NamedPolygonsDialog.vue";
import ImagePreviewControls from "../../../src/components/image/ImagePreviewControls.vue";
import PluginProgressDialog from "../../../src/components/application/PluginProgressDialog.vue";
import VideoPlaybackOptions from "../../../src/components/video/VideoPlaybackOptions.vue";
import VideoAdjustDialog from "../../../src/components/video/VideoAdjustDialog.vue";
import { defaultVideoAppearance } from "../../../src/types/video-view";
import type { ImageWindow } from "../../../src/types/image-window";
import { formStubs } from "../support/form-stubs";

const slider = {
    name: "QSlider",
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template:
        '<input type="range" :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))" />'
};
const global = {
    stubs: {
        ...formStubs,
        QSlider: slider,
        QMenu: { template: "<div><slot /></div>" },
        QSpace: true,
        QLinearProgress: true
    }
};

test("named polygon controls keep drafts local and emit explicit selection, rename and deletion", async () => {
    const widget: ImageWindow = {
        id: 1,
        image: {
            path: "/image.png",
            name: "image.png",
            pluginId: "nova.raster",
            pluginName: "Raster"
        },
        rect: { x: 0, y: 0, width: 100, height: 100 },
        z: 1,
        minimized: false,
        maximized: false,
        polygons: [
            {
                id: "one",
                name: "Region",
                points: [
                    { row: 0, column: 0 },
                    { row: 0, column: 10 },
                    { row: 10, column: 0 }
                ]
            }
        ],
        activePolygonId: "one"
    };
    const wrapper = mount(NamedPolygonsDialog, {
        props: { widget, error: "Rename failed" },
        global
    });
    await wrapper.get('[aria-label="Rename Region"]').trigger("click");
    expect(wrapper.emitted("rename")).toEqual([["one", "Region"]]);
    await wrapper
        .get('input[aria-label="Polygon name: Region"]')
        .setValue("New region");
    await wrapper.get('[aria-label="Rename Region"]').trigger("click");
    expect(wrapper.emitted("rename")!.at(-1)).toEqual(["one", "New region"]);
    expect(widget.polygons![0]!.name).toBe("Region");
    await wrapper.get('[aria-label="Select Region"]').trigger("click");
    await wrapper.get('[aria-label="Delete Region"]').trigger("click");
    expect(wrapper.emitted("select")).toEqual([["one"]]);
    expect(wrapper.emitted("remove")).toEqual([["one"]]);
    expect(wrapper.get('[role="alert"]').text()).toBe("Rename failed");
    wrapper
        .findComponent({ name: "QInput" })
        .vm.$emit("update:modelValue", null);
    await wrapper.get('[aria-label="Rename Region"]').trigger("click");
    expect(wrapper.emitted("rename")!.at(-1)).toEqual(["one", ""]);
    await wrapper.get('[aria-label="Close polygons"]').trigger("click");
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Done")!
        .trigger("click");
    wrapper
        .findComponent(formStubs.QDialog)
        .vm.$emit("update:modelValue", true);
    wrapper
        .findComponent(formStubs.QDialog)
        .vm.$emit("update:modelValue", false);
    expect(wrapper.emitted("close")).toHaveLength(3);
    wrapper.unmount();
});

test("preview zoom controls respect fit and maximum zoom and emit toolbar actions", async () => {
    const wrapper = mount(ImagePreviewControls, {
        props: { zoom: 2, pan: true, disabled: false },
        global
    });
    for (const label of [
        "Zoom in preview",
        "Zoom out preview",
        "Fit preview",
        "Pan preview"
    ]) {
        await wrapper.get(`[aria-label="${label}"]`).trigger("click");
    }
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Actual Size")!
        .trigger("click");
    expect(wrapper.emitted("zoom")).toEqual([[2.5], [1.6]]);
    expect(wrapper.emitted("fit")).toHaveLength(1);
    expect(wrapper.emitted("actualSize")).toHaveLength(1);
    expect(wrapper.emitted("togglePan")).toHaveLength(1);
    wrapper.unmount();
});

test("processing progress floors its display percentage and prevents cancelling finalization", async () => {
    const wrapper = mount(PluginProgressDialog, {
        props: {
            progress: {
                title: "Processing",
                message: "Reading",
                percent: 24.9
            },
            cancelling: false
        },
        global
    });
    expect(wrapper.text()).toContain("24%");
    await wrapper.get("button").trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
    await wrapper.setProps({ cancelling: true } as Partial<
        InstanceType<typeof PluginProgressDialog>["$props"]
    >);
    expect(wrapper.text()).toContain("Cancelling");
    expect(wrapper.get("button").attributes("disabled")).toBeDefined();
    await wrapper.setProps({
        cancelling: false,
        progress: { title: "Processing", message: "Saving", percent: 95 }
    } as Partial<InstanceType<typeof PluginProgressDialog>["$props"]>);
    expect(wrapper.get("button").attributes("disabled")).toBeDefined();
    await wrapper.setProps({ progress: null } as Partial<
        InstanceType<typeof PluginProgressDialog>["$props"]
    >);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    wrapper.unmount();
});

test("video playback options emit speed, loop and fullscreen without modifying their props", async () => {
    const wrapper = mount(VideoPlaybackOptions, {
        props: { speed: 1, loop: false, disabled: false, compact: true },
        global
    });
    const range = wrapper.get("input");
    await range.setValue("1.5");
    expect(wrapper.emitted("speed")).toEqual([[1.5]]);
    wrapper
        .findComponent({ name: "QSlider" })
        .vm.$emit("update:modelValue", null);
    expect(wrapper.emitted("speed")).toHaveLength(1);
    await wrapper
        .findAll("button")
        .find(button => button.text() === "Normal (1×)")!
        .trigger("click");
    expect(wrapper.emitted("speed")!.at(-1)).toEqual([1]);
    await wrapper.get('[aria-label="Loop"]').trigger("click");
    expect(wrapper.emitted("loop")).toEqual([[true]]);
    await wrapper.get('[aria-label="Fullscreen video"]').trigger("click");
    expect(wrapper.emitted("fullscreen")).toHaveLength(1);
    wrapper.unmount();
});

test("video adjustments preview local settings, reset, cancel and apply an independent copy", async () => {
    const appearance = {
        ...defaultVideoAppearance(),
        rotation: 90 as const,
        flipX: true,
        flipY: true
    };
    const wrapper = mount(VideoAdjustDialog, {
        props: { appearance, preview: "data:image/png;base64,AA==" },
        global
    });
    await wrapper.get('input[aria-label="Video brightness"]').setValue("50");
    await wrapper.get('select[aria-label="Video effect"]').setValue("sepia");
    expect(wrapper.get("img").attributes("style")).toContain("sepia(1)");
    expect(appearance.brightness).toBe(100);
    const click = async (label: string) =>
        wrapper
            .findAll("button")
            .find(button => button.text() === label)!
            .trigger("click");
    await click("Apply");
    expect(wrapper.emitted("apply")![0]![0]).toMatchObject({
        brightness: 50,
        effect: "sepia"
    });
    await click("Reset");
    await click("Apply");
    expect(wrapper.emitted("apply")![1]![0]).toEqual(defaultVideoAppearance());
    await click("Cancel");
    wrapper.findComponent(formStubs.QDialog).vm.$emit("hide");
    expect(wrapper.emitted("close")).toHaveLength(2);
    wrapper.unmount();
});
