import { expect, test } from "vitest";
import path from "node:path";
import {
    resolvePythonRuntime,
    type PythonRuntimeContext
} from "../../src-electron/electron-assets/plugins/scientific-imagery/backend/python-runtime";

const packaged: PythonRuntimeContext = {
    platform: "darwin",
    resourcesPath: "/Applications/Nova.app/Contents/Resources",
    packaged: true,
    home: "/Users/example",
    exists: () => true
};

test("packaged defaults use private Python even when a user environment exists", () => {
    expect(resolvePythonRuntime("auto", packaged)).toEqual({
        python: path.join(packaged.resourcesPath!, "python/bin/python3"),
        bundled: true
    });
    expect(resolvePythonRuntime(undefined, packaged)).toEqual(
        resolvePythonRuntime("auto", packaged)
    );
    expect(
        resolvePythonRuntime("auto", {
            ...packaged,
            platform: "win32",
            resourcesPath: "C:/Program Files/Nova/resources"
        })
    ).toEqual({
        python: path.join(
            "C:/Program Files/Nova/resources",
            "python/python.exe"
        ),
        bundled: true
    });
});

test("explicit interpreter overrides remain authoritative", () => {
    expect(resolvePythonRuntime("~/custom/python", packaged)).toEqual({
        python: path.join(packaged.home, "custom/python"),
        bundled: false
    });
    expect(resolvePythonRuntime("python-custom", packaged)).toEqual({
        python: "python-custom",
        bundled: false
    });
    expect(() => resolvePythonRuntime("", packaged)).toThrow("nonempty");
});

test("a broken installed runtime reports an installation error without using system Python", () => {
    expect(() =>
        resolvePythonRuntime("auto", { ...packaged, exists: () => false })
    ).toThrow("Reinstall Nova");
});

test("development uses its local environment or the platform Python command", () => {
    expect(
        resolvePythonRuntime("auto", { ...packaged, packaged: false }).python
    ).toBe(path.join(packaged.home, ".nova/bin/python3"));
    expect(
        resolvePythonRuntime("auto", {
            ...packaged,
            packaged: false,
            exists: () => false
        }).python
    ).toBe("python3");
    expect(
        resolvePythonRuntime("auto", {
            ...packaged,
            packaged: false,
            platform: "win32",
            exists: () => false
        }).python
    ).toBe("python");
});
