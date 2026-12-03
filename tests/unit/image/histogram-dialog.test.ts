// @vitest-environment jsdom
import { mount, flushPromises } from "@vue/test-utils";
import { expect, test, vi } from "vitest";
import HistogramDialog from "../../../src/components/histogram/HistogramDialog.vue";
import type { ImageWindow } from "../../../src/types/image-window";
import type { HistogramData } from "../../../src/types/histogram";
import { formStubs } from "../support/form-stubs";

const mocked = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../../src/utils/histogram", async original => ({
    ...(await original<object>()),
    readHistogram: mocked.read
}));
const histogram: HistogramData = {
    counts: [2, 2],
    edges: [0, 1, 2],
    valueLabel: "Power",
    sampleCount: 4,
    sampled: false,
    origin: "source"
};
const widget: ImageWindow = {
    id: 1,
    image: {
        name: "image",
        path: "/image",
        pluginId: "reader",
        pluginName: "Reader"
    },
    rect: { x: 0, y: 0, width: 100, height: 100 },
    z: 1,
    minimized: false,
    maximized: false,
    region: [
        { row: 0, column: 0 },
        { row: 0, column: 10 },
        { row: 10, column: 0 }
    ],
    activePolygonId: "region",
    polygons: [{ id: "region", name: "Target", points: [] }]
};
const global = {
    stubs: {
        ...formStubs,
        QSpace: true,
        QCheckbox: {
            name: "QCheckbox",
            props: ["modelValue"],
            emits: ["update:modelValue"],
            template:
                '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />'
        },
        QBtnToggle: true,
        HistogramChart: {
            props: ["data", "name", "percent"],
            template:
                '<div class="chart">{{ name }}: {{ data.sampleCount }}</div>'
        },
        ClassificationBanner: true
    }
};

test("histograms switch polygon scope, handle independent errors and refresh successfully", async () => {
    mocked.read.mockReset().mockResolvedValue(histogram);
    const wrapper = mount(HistogramDialog, {
        props: { images: [widget] },
        global
    });
    expect(wrapper.text()).toContain("Loading histogram");
    await flushPromises();
    expect(wrapper.text()).toContain("Target");
    expect(wrapper.get(".chart").text()).toContain("4");
    expect(mocked.read).toHaveBeenLastCalledWith(widget.image, widget.region);
    mocked.read.mockRejectedValueOnce("Unable to read");
    await wrapper.get('input[type="checkbox"]').setValue(false);
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toBe("Unable to read");
    expect(wrapper.text()).toContain("Whole image");
    mocked.read.mockRejectedValueOnce(new Error("File disappeared"));
    const refresh = () =>
        wrapper
            .findAll("button")
            .find(button => button.text() === "Refresh")!
            .trigger("click");
    await refresh();
    await flushPromises();
    expect(wrapper.text()).toContain("File disappeared");
    await refresh();
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    await wrapper.get('[aria-label="Close histograms"]').trigger("click");
    wrapper
        .findComponent(formStubs.QDialog)
        .vm.$emit("update:modelValue", false);
    expect(wrapper.emitted("close")).toHaveLength(2);
    wrapper.unmount();
});

test("restarted and closed histogram requests discard stale successes and failures", async () => {
    let finish!: (value: HistogramData) => void,
        reject!: (error: Error) => void;
    mocked.read
        .mockReset()
        .mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    finish = resolve;
                })
        )
        .mockImplementationOnce(
            () =>
                new Promise((_, fail) => {
                    reject = fail;
                })
        )
        .mockResolvedValue(histogram);
    const wrapper = mount(HistogramDialog, {
        props: { images: [widget] },
        global
    });
    await wrapper.get('input[type="checkbox"]').setValue(false);
    finish(histogram);
    await flushPromises();
    expect(wrapper.text()).toContain("Loading histogram");
    await wrapper.get('input[type="checkbox"]').setValue(true);
    await flushPromises();
    expect(wrapper.text()).toContain("image: 4");
    reject(new Error("Old request"));
    await flushPromises();
    expect(wrapper.text()).not.toContain("Old request");
    wrapper.unmount();
});
