import { test } from "vitest";
import assert from "node:assert/strict";
import { pluginDialogOptions } from "../../../src-electron/plugin-dialogs";

test("plugin dialogs validate suffixes and copy preferences into native options", () => {
    const options = {
        title: "Select source",
        extensions: ["nitf", "sicd"],
        defaultPath: "source.sicd"
    };
    const native = pluginDialogOptions(options);
    assert.deepEqual(native, {
        title: "Select source",
        defaultPath: "source.sicd",
        filters: [{ name: "Select source", extensions: ["nitf", "sicd"] }]
    });
    options.extensions.push("png");
    assert.equal(native.filters[0]!.extensions.length, 2);
    for (const value of [
        null,
        {},
        { title: "", extensions: ["sicd"] },
        { title: "Source", extensions: [] },
        { title: "Source", extensions: ["*.sicd"] },
        { title: "Source", extensions: ["sicd"], defaultPath: 1 }
    ]) {
        assert.throws(
            () => pluginDialogOptions(value as never),
            /Invalid plugin file dialog/
        );
    }
});
