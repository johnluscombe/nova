import { mount, flushPromises } from "@vue/test-utils";
// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import RawMetadata from "../../../src/components/panels/RawMetadata.vue";
import type { ImageAPI, ImageInfo } from "../../../src/types/image";

const global = {
    stubs: {
        QDialog: {
            props: ["modelValue"],
            template: '<div v-if="modelValue"><slot /></div>'
        },
        QCard: { template: "<div><slot /></div>" },
        QCardSection: { template: "<div><slot /></div>" },
        QCardActions: { template: "<div><slot /></div>" },
        QBtn: {
            props: ["label"],
            emits: ["click"],
            template: "<button @click=\"$emit('click')\">{{ label }}</button>"
        }
    }
};

const image: ImageInfo = {
    path: "/source",
    name: "Source",
    pluginId: "custom",
    pluginName: "Custom"
};
afterEach(() => {
    delete window.images;
    Reflect.deleteProperty(navigator, "clipboard");
});

/**
 * Expand metadata using the same toggle event emitted by the browser.
 *
 * @param wrapper - Wrapper used by expand.
 */
async function expand(wrapper: ReturnType<typeof mount>) {
    await wrapper.get("button").trigger("click");
    await flushPromises();
}

test("raw metadata loads lazily and retains readable structure across collapse", async () => {
    const read = vi.fn().mockResolvedValue({
        format: "json",
        content: '{\n  "original": [1, 2]\n}'
    });
    window.images = { rawMetadata: read } as unknown as ImageAPI;
    const wrapper = mount(RawMetadata, { props: { image }, global });
    expect(read).not.toHaveBeenCalled();
    await expand(wrapper);
    expect(wrapper.get("pre").text()).toBe(
        JSON.stringify({ original: [1, 2] }, null, 2)
    );
    await wrapper.setProps({
        image: { ...image, metadata: { Updated: true } }
    } as Record<string, unknown>);
    expect(wrapper.get("pre").text()).toContain("original");
    await expand(wrapper);
    await expand(wrapper);
    expect(wrapper.find("pre").exists()).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    wrapper.unmount();
});

test("source changes discard stale results and report unsupported metadata", async () => {
    let finish!: (value: unknown) => void;
    const read = vi
        .fn()
        .mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    finish = resolve;
                })
        )
        .mockRejectedValue(
            new Error("Raw metadata is unavailable for this reader.")
        );
    window.images = { rawMetadata: read } as unknown as ImageAPI;
    const wrapper = mount(RawMetadata, { props: { image }, global });
    await expand(wrapper);
    await wrapper.setProps({ image: { ...image, path: "/other" } } as Record<
        string,
        unknown
    >);
    finish({ format: "text", content: "old source" });
    await flushPromises();
    expect(wrapper.text()).not.toContain("old source");
    expect(wrapper.get('[role="alert"]').text()).toContain("unavailable");
    wrapper.unmount();
});

test("Copy All copies every formatted document and reports clipboard failures without hiding metadata", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText }
    });
    window.images = {
        rawMetadata: vi.fn().mockResolvedValue({
            format: "json",
            content: JSON.stringify({
                label: "Example",
                xml: "<root><child>1</child></root>"
            })
        })
    } as unknown as ImageAPI;
    const wrapper = mount(RawMetadata, { props: { image }, global });
    await expand(wrapper);
    const copy = wrapper.get('[aria-label="Copy all metadata"]');
    expect(copy.text()).toBe("");
    await copy.trigger("click");
    await flushPromises();
    const copied = writeText.mock.calls[0]![0];
    expect(copied).toContain('"label": "Example"');
    expect(copied).toContain("xml\n\n<root>\n  <child>1</child>\n</root>");
    expect(wrapper.get('[role="status"]').text()).toBe("Copied to clipboard.");
    writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
    await copy.trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toContain("Could not copy");
    expect(wrapper.findAll("pre")).toHaveLength(2);
    wrapper.unmount();
});
