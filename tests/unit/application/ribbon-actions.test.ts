// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Component } from "vue";
import Ribbon from "../../../src/components/application/WorkspaceRibbon.vue";

test("ribbon commands, scaling choices, and plugin actions retain their declared identities", async () => {
    const container = { template: "<div><slot /></div>" };
    const stubs: Record<string, Component> = Object.fromEntries(
        [
            "QMenu",
            "QList",
            "QItemSection",
            "QIcon",
            "QSeparator",
            "QLinearProgress"
        ].map(name => [name, container])
    );
    stubs.QTabs = {
        name: "QTabs",
        props: ["modelValue"],
        emits: ["update:modelValue"],
        template: "<div><slot /></div>"
    };
    stubs.QTab = { props: ["label"], template: "<span>{{ label }}</span>" };
    stubs.QBtn = {
        props: ["label", "disable"],
        emits: ["click"],
        template:
            '<div><button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button><slot /></div>'
    };
    stubs.QItem = {
        props: ["disable"],
        emits: ["click"],
        template:
            '<button :disabled="disable" @click="$emit(\'click\')"><slot /></button>'
    };
    const wrapper = mount(Ribbon, {
        props: {
            busy: false,
            hasWorkspace: true,
            hasActiveWidget: true,
            hasSliceImage: true,
            hasActiveStatistics: true,
            axesActive: true,
            pixelValuesActive: true,
            sliceModeActive: true,
            cropState: { available: true, active: true },
            regionState: { available: true, selected: true, drawing: true },
            imageContext: {
                available: true,
                scientific: true,
                canSave: true
            },
            scalingState: {
                options: ["amplitude", "real"],
                value: "amplitude",
                loading: false
            },
            pluginStatus: {
                directory: "/plugins",
                errors: [],
                plugins: [
                    {
                        apiVersion: 1,
                        id: "test",
                        name: "Test",
                        main: "index.ts",
                        extensions: ["test"],
                        ribbon: {
                            tabs: [
                                {
                                    id: "home",
                                    label: "Home",
                                    groups: [
                                        {
                                            id: "file",
                                            label: "File",
                                            buttons: [
                                                {
                                                    id: "file-action",
                                                    label: "Plugin file"
                                                }
                                            ]
                                        },
                                        {
                                            id: "image",
                                            label: "Image",
                                            buttons: [
                                                {
                                                    id: "image-action",
                                                    label: "Plugin image"
                                                }
                                            ]
                                        }
                                    ]
                                },
                                {
                                    id: "empty",
                                    label: "Empty tab",
                                    groups: [
                                        {
                                            id: "empty",
                                            label: "Empty group",
                                            buttons: []
                                        }
                                    ]
                                },
                                {
                                    id: "tools",
                                    label: "Tools",
                                    groups: [
                                        {
                                            id: "extra",
                                            label: "Extra",
                                            buttons: [
                                                {
                                                    id: "extra-action",
                                                    label: "Plugin extra",
                                                    requiresWorkspace: true
                                                }
                                            ]
                                        }
                                    ]
                                }
                            ]
                        }
                    }
                ]
            }
        },
        global: { stubs, directives: { "close-popup": () => {} } }
    });
    const click = async (label: string) => {
        await wrapper
            .findAll("button")
            .find(button => button.text() === label)!
            .trigger("click");
    };

    try {
        const openDeveloperTools = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("windowControls", { openDeveloperTools });
        expect(
            wrapper.find('[aria-labelledby="developer-group-label"]').exists()
        ).toBe(true);
        await click("Developer Tools");
        expect(openDeveloperTools).toHaveBeenCalledOnce();

        vi.stubEnv("DEV", false);
        const production = mount(Ribbon, {
            props: wrapper.props(),
            global: { stubs, directives: { "close-popup": () => {} } }
        });
        try {
            expect(
                production
                    .find('[aria-labelledby="developer-group-label"]')
                    .exists()
            ).toBe(false);
        } finally {
            production.unmount();
            vi.unstubAllEnvs();
        }

        expect(wrapper.find('[title="Close workspace"]').exists()).toBe(false);
        for (const [label, event] of [
            ["New", "newWorkspace"],
            ["Open", "openWorkspace"],
            ["Add Image", "openImage"],
            ["Save", "saveWorkspace"],
            ["Export", "saveImage"],
            ["Settings", "settings"],
            ["Help", "help"],
            ["About", "about"]
        ]) {
            await click(label!);
            expect(wrapper.emitted(event!)).toHaveLength(1);
        }
        await click("Plugin file");
        await click("Plugin image");
        expect(wrapper.emitted("pluginAction")).toEqual([
            ["test", "file-action"],
            ["test", "image-action"]
        ]);
        wrapper
            .getComponent({ name: "QTabs" })
            .vm.$emit("update:modelValue", "image-tools");
        await wrapper.vm.$nextTick();
        for (const [label, event] of [
            ["Metadata", "metadata"],
            ["Axes", "axes"],
            ["Pixel Values", "pixelValues"],
            ["Color Scale", "colorScale"],
            ["Crop", "crop"],
            ["Attach Metadata", "attachMetadata"]
        ]) {
            await click(label!);
            expect(wrapper.emitted(event!)).toHaveLength(1);
        }
        await click("Real");
        expect(wrapper.emitted("scaling")).toEqual([["real"]]);
        expect(
            wrapper.find('[aria-labelledby="zoom-group-label"]').exists()
        ).toBe(true);
        expect(wrapper.text()).not.toContain("Clear Region");
        wrapper
            .getComponent({ name: "QTabs" })
            .vm.$emit("update:modelValue", "analysis-tools");
        await wrapper.vm.$nextTick();
        expect(
            wrapper
                .find('[aria-labelledby="analysis-zoom-group-label"]')
                .exists()
        ).toBe(true);
        expect(wrapper.text()).not.toContain("Attach Metadata");
        for (const [label, event] of [
            ["Statistics", "statistics"],
            ["Histogram", "histogram"],
            ["Polygon", "polygon"],
            ["Clear Region", "clearRegion"],
            ["Slice", "slice"]
        ]) {
            await click(label!);
            expect(wrapper.emitted(event!)).toHaveLength(1);
        }
        expect(
            wrapper
                .findAllComponents({ name: "QTab" })
                .map(tab => tab.props("label"))
        ).not.toContain("Empty tab");
        expect(wrapper.text()).not.toContain("Form SICD");
        expect(wrapper.text()).not.toContain("Create SIDD");
        expect(
            wrapper
                .findAllComponents({ name: "QTab" })
                .map(tab => tab.props("label"))
        ).not.toContain("Processing");
        wrapper
            .getComponent({ name: "QTabs" })
            .vm.$emit("update:modelValue", "test:tools");
        await wrapper.vm.$nextTick();
        await click("Plugin extra");
        expect(wrapper.emitted("pluginAction")?.at(-1)).toEqual([
            "test",
            "extra-action"
        ]);
        wrapper
            .getComponent({ name: "QTabs" })
            .vm.$emit("update:modelValue", "analysis-tools");
        await wrapper.vm.$nextTick();
        await wrapper.setProps({
            imageContext: { available: true, standard: true, scientific: false }
        } as Record<string, unknown>);
        expect(wrapper.text()).toContain("Metadata");
        expect(wrapper.text()).not.toContain("Statistics");
        expect(
            wrapper
                .find('[aria-labelledby="analysis-zoom-group-label"]')
                .exists()
        ).toBe(false);
        expect(
            wrapper.find('[aria-labelledby="zoom-group-label"]').exists()
        ).toBe(true);
        await wrapper.setProps({ imageContext: { available: false } } as Record<
            string,
            unknown
        >);
        expect(
            wrapper.find('[aria-labelledby="workspace-group-label"]').exists()
        ).toBe(true);
    } finally {
        wrapper.unmount();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    }
});
