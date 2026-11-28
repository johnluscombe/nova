import { test, expect } from "vitest";
import {
    cpSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { materializeRuntimeLinks } from "../../../scripts/prepare-python-runtime";

test("runtime aliases survive Packager resource copying without links to the build machine", () => {
    const temporary = mkdtempSync(path.join(tmpdir(), "nova-runtime-link-"));
    try {
        const source = path.join(temporary, "source");
        mkdirSync(path.join(source, "bin"), { recursive: true });
        writeFileSync(
            path.join(source, "bin/python3.12"),
            "standalone interpreter"
        );
        symlinkSync("python3.12", path.join(source, "bin/python3"));
        materializeRuntimeLinks(source);
        const copied = path.join(temporary, "application resources/python");
        cpSync(source, copied, { recursive: true });
        rmSync(source, { recursive: true });
        expect(
            lstatSync(path.join(copied, "bin/python3")).isSymbolicLink()
        ).toBe(false);
        expect(readFileSync(path.join(copied, "bin/python3"), "utf8")).toBe(
            "standalone interpreter"
        );
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});
