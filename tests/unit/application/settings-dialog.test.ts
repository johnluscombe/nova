// @vitest-environment jsdom
import { test, expect } from "vitest";
import { mount } from "@vue/test-utils";
import SettingsDialog from "../../../src/components/application/SettingsDialog.vue";

test.each([false, true])(
    "creation settings stay hidden with scientific readers installed: %s",
    async installed => {
        const wrapper = mount(SettingsDialog, {
            props: {
                modelValue: true,
                pluginStatus: {
                    directory: "/plugins",
                    plugins: installed
                        ? [
                              {
                                  apiVersion: 1,
                                  id: "nova.nga-imagery-reader",
                                  name: "CPHD",
                                  main: "index.ts",
                                  extensions: ["cphd"],
                                  imageTab: "CPHD"
                              }
                          ]
                        : [],
                    errors: []
                }
            },
            global: {
                stubs: {
                    QDialog: { template: "<div><slot /></div>" },
                    QCard: { template: "<div><slot /></div>" },
                    QTabs: { template: "<div><slot /></div>" },
                    QTab: {
                        props: ["label"],
                        template: '<button role="tab">{{ label }}</button>'
                    },
                    QCardSection: { template: "<div><slot /></div>" },
                    QCardActions: { template: "<div><slot /></div>" },
                    QSelect: true,
                    QBtn: true,
                    QIcon: true,
                    QSeparator: true
                }
            }
        });

        try {
            expect(
                wrapper.findAll('[role="tab"]').map(tab => tab.text())
            ).toEqual(["General"]);
            expect(wrapper.text()).not.toContain("CPHD image formation");
            expect(wrapper.text()).not.toContain("SICD to SIDD");
        } finally {
            wrapper.unmount();
        }
    }
);
