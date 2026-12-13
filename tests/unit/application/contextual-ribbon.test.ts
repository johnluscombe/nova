import { expect, test } from "vitest";
import type { RibbonTab } from "@nova/plugin-sdk";
import { ribbonTabMatchesImage } from "../../../src/types/ribbon";

const tab: RibbonTab = {
    id: "processing",
    label: "Processing",
    contextual: true,
    groups: [
        {
            id: "tools",
            label: "Tools",
            buttons: [
                {
                    id: "form",
                    label: "Form",
                    sourcePlugins: ["reader"],
                    sourceProductTypes: ["cphd", "sicd"],
                    requiresWorkspace: true
                },
                { id: "chain", label: "Chain", requiresProcessingChain: true },
                { id: "runtime", label: "Check Runtime" }
            ]
        }
    ]
};

test("contextual tabs match source actions or recorded history, ignoring general actions", () => {
    const image = { path: "/image", pluginId: "reader", productType: "cphd" };
    expect(ribbonTabMatchesImage(tab, null, false)).toBe(false);
    expect(ribbonTabMatchesImage(tab, null, true)).toBe(false);
    expect(ribbonTabMatchesImage(tab, image, false)).toBe(true);
    expect(
        ribbonTabMatchesImage(tab, { ...image, productType: "sicd" }, false)
    ).toBe(true);
    expect(
        ribbonTabMatchesImage(tab, { ...image, productType: "sidd" }, false)
    ).toBe(false);
    expect(
        ribbonTabMatchesImage(tab, { ...image, pluginId: "other" }, false)
    ).toBe(false);
    expect(
        ribbonTabMatchesImage(
            tab,
            { path: image.path, pluginId: image.pluginId },
            false
        )
    ).toBe(false);
    expect(
        ribbonTabMatchesImage(tab, { ...image, productType: "sidd" }, true)
    ).toBe(true);
    expect(
        ribbonTabMatchesImage(tab, { ...image, pluginId: "raster" }, true)
    ).toBe(true);
    expect(
        ribbonTabMatchesImage({ ...tab, contextual: false }, null, false)
    ).toBe(true);
});
