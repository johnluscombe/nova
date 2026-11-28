// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
});

test("appearance preferences reject invalid values and recover from corrupt storage", async () => {
    localStorage.setItem("nova.settings.theme", "unsupported");
    localStorage.setItem("nova.settings.color", "unsupported");
    const themes = await import("../../../src/composables/useTheme");
    const colors = await import("../../../src/composables/useAppColor");
    expect(themes.selectedTheme.value).toBe("system");
    expect(colors.selectedAppColor.value).toBe("blue");
    expect(() => themes.validateTheme(null)).toThrow(/Choose/);
    expect(() => colors.validateAppColor({})).toThrow(/Choose/);
    themes.saveTheme("dark");
    colors.saveAppColor("teal");
    themes.previewTheme.value = "light";
    colors.previewAppColor.value = "orange";
    expect(themes.activeTheme.value).toBe("light");
    expect(colors.activeAppColor.value).toBe("orange");
    expect(localStorage.getItem("nova.settings.theme")).toBe("dark");
    expect(localStorage.getItem("nova.settings.color")).toBe("teal");
    themes.previewTheme.value = null;
    colors.previewAppColor.value = null;
    expect(themes.activeTheme.value).toBe("dark");
    expect(colors.activeAppColor.value).toBe("teal");
});

test("failed preference writes leave the saved appearance active", async () => {
    const themes = await import("../../../src/composables/useTheme");
    const colors = await import("../../../src/composables/useAppColor");
    const theme = themes.selectedTheme.value,
        color = colors.selectedAppColor.value;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage full");
    });
    expect(() => themes.saveTheme("light")).toThrow("storage full");
    expect(() => colors.saveAppColor("purple")).toThrow("storage full");
    expect(themes.selectedTheme.value).toBe(theme);
    expect(colors.selectedAppColor.value).toBe(color);
});
