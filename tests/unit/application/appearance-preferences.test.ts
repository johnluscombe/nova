// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
});

test("appearance preferences reject invalid values and recover from corrupt storage", async () => {
    localStorage.setItem("nova.settings.theme", "unsupported");
    const themes = await import("../../../src/composables/useTheme");
    expect(themes.selectedTheme.value).toBe("system");
    expect(() => themes.validateTheme(null)).toThrow(/Choose/);
    themes.saveTheme("dark");
    themes.previewTheme.value = "light";
    expect(themes.activeTheme.value).toBe("light");
    expect(localStorage.getItem("nova.settings.theme")).toBe("dark");
    themes.previewTheme.value = null;
    expect(themes.activeTheme.value).toBe("dark");
});

test("failed preference writes leave the saved appearance active", async () => {
    const themes = await import("../../../src/composables/useTheme");
    const theme = themes.selectedTheme.value;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage full");
    });
    expect(() => themes.saveTheme("light")).toThrow("storage full");
    expect(themes.selectedTheme.value).toBe(theme);
});
