// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import DataImportDialog from "../../../src/components/data-import/DataImportDialog.vue";
import {
    type DataImportRequest,
    type DataImportInspection
} from "../../../src/types/data-import";
import { formStubs } from "../support/form-stubs";

let wrapper: VueWrapper | undefined;
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    Reflect.deleteProperty(window, "images");
});

/** Set up the renderer-facing host contract, retaining its request subscription. */
function setup(format: DataImportInspection["format"] = "npz") {
    let request: (value: DataImportRequest) => void = () => {};
    const unsubscribe = vi.fn();
    const inspection: DataImportInspection = {
        format,
        defaults: { format, dtype: "float32", shape: [2, 3] },
        notes: [],
        datasets: [
            { name: "image", shape: [2, 3], dtype: "float32", supported: true },
            {
                name: "cube",
                shape: [4, 2, 3],
                dtype: "complex64",
                supported: true
            },
            { name: "x", shape: [3], dtype: "float64", supported: true },
            { name: "text", shape: [], dtype: "object", supported: false }
        ]
    };
    const preview = {
        width: 3,
        height: 2,
        dtype: "float32",
        previewDataUrl: "data:image/png;base64,AA==",
        values: [
            [1, 2, 3],
            [4, 5, 6]
        ]
    };
    const inspect = vi.fn(
        async (_id: string, _options?: unknown, isPreview?: boolean) =>
            isPreview ? preview : inspection
    );
    const answer = vi.fn().mockResolvedValue(undefined);
    window.images = {
        onDataImportRequest: (callback: (value: DataImportRequest) => void) => {
            request = callback;
            return unsubscribe;
        },
        inspectDataImport: inspect,
        answerDataImport: answer
    } as unknown as NonNullable<typeof window.images>;
    wrapper = mount(DataImportDialog, { global: { stubs: formStubs } });
    return {
        inspection,
        inspect,
        answer,
        unsubscribe,
        request: (id = "first", filePath = "/data/image.npz") =>
            request({ id, filePath })
    };
}

/** Interact with footer controls by their visible labels. */
async function click(label: string) {
    const button = wrapper!
        .findAll("button")
        .find(button => button.text() === label)!;
    await button.trigger("click");
    await flushPromises();
}

test("dataset search, plane selection and preview validation preserve the chosen source", async () => {
    const host = setup();
    host.request();
    await flushPromises();
    expect(wrapper!.text()).toContain("/data/image.npz");
    const dataset = wrapper!
        .findAllComponents({ name: "QSelect" })
        .find(field => field.props("label") === "Array or dataset")!;
    dataset.vm.$emit("filter", "CUBE", (update: () => void) => update());
    await flushPromises();
    expect(dataset.props("options")).toHaveLength(1);
    dataset.vm.$emit("filter", "", (update: () => void) => update());
    dataset.vm.$emit("update:modelValue", "cube");
    await flushPromises();
    await click("Preview");
    expect(host.inspect.mock.calls.at(-1)![1]).toMatchObject({
        dataset: "cube",
        shape: [4, 2, 3],
        rowAxis: 1,
        columnAxis: 2,
        indices: [0, 0, 0]
    });
    expect(
        wrapper!.get('table[aria-label="Source value preview"]').text()
    ).toContain("123");
    await click("Open Data");
    expect(host.answer.mock.calls[0]![0]).toBe("first");
    expect(host.answer.mock.calls[0]![1]).toMatchObject({
        source: "/data/image.npz",
        dataset: "cube"
    });
    expect(wrapper!.find('[role="dialog"]').exists()).toBe(false);
});

test("invalid axes cannot preview, edits invalidate prior validation, and retry errors stay visible", async () => {
    const host = setup();
    host.request();
    await flushPromises();
    await wrapper!.get('input[aria-label="Row spacing"]').setValue("0");
    await click("Preview");
    expect(wrapper!.text()).toContain("Check dimensions");
    expect(host.inspect).toHaveBeenCalledTimes(1);
    await wrapper!.get('input[aria-label="Row spacing"]').setValue("1");
    host.inspect.mockRejectedValueOnce(new Error("Source unavailable"));
    await click("Preview");
    expect(wrapper!.text()).toContain("Source unavailable");
    await click("Preview");
    host.answer.mockRejectedValueOnce(new Error("Source changed"));
    await click("Open Data");
    expect(wrapper!.text()).toContain("Source changed");
    await wrapper!.get('input[aria-label="Column origin"]').setValue("10");
    const open = wrapper!
        .findAll("button")
        .find(button => button.text() === "Open Data")!;
    expect(open.attributes("disabled")).toBeDefined();
    await click("Cancel");
    expect(host.answer).toHaveBeenLastCalledWith("first", null);
});

test.each(["BSQ", "BIL", "BIP"])(
    "raw %s layout sends the correct source dimension order",
    async layout => {
        const host = setup("raw");
        host.request("raw", "/data/source.bin");
        await flushPromises();
        await wrapper!.get('input[aria-label="Rows"]').setValue("2");
        await wrapper!.get('input[aria-label="Columns"]').setValue("3");
        await wrapper!.get('input[aria-label="Bands"]').setValue("4");
        const field = wrapper!
            .findAllComponents({ name: "QSelect" })
            .find(field => field.props("options")?.includes("BSQ"))!;
        field.vm.$emit("update:modelValue", layout);
        await flushPromises();
        await click("Preview");
        const shape =
            layout === "BSQ"
                ? [4, 2, 3]
                : layout === "BIL"
                  ? [2, 4, 3]
                  : [2, 3, 4];
        expect(host.inspect.mock.calls.at(-1)![1]).toMatchObject({
            shape,
            rowAxis: layout === "BSQ" ? 1 : 0,
            columnAxis: layout === "BIP" ? 1 : 2
        });
    }
);

test("cancelled inspections cannot overwrite a newer file and unmount releases its subscription", async () => {
    const host = setup();
    let finish: (value: unknown) => void = () => {};
    host.inspect.mockImplementationOnce(
        () =>
            new Promise(resolve => {
                finish = resolve;
            }) as never
    );
    host.request("old", "/data/old.npz");
    await flushPromises();
    await click("Cancel");
    host.request("new", "/data/new.npz");
    await flushPromises();
    finish({ ...host.inspection, notes: ["Old source must not appear"] });
    await flushPromises();
    expect(wrapper!.text()).toContain("/data/new.npz");
    expect(wrapper!.text()).not.toContain("Old source must not appear");
    wrapper!.unmount();
    wrapper = undefined;
    expect(host.unsubscribe).toHaveBeenCalledOnce();
    expect(host.answer).toHaveBeenLastCalledWith("new", null);
});

test("CSV parsing errors retain editable controls for correcting the source layout", async () => {
    const host = setup("csv");
    host.inspect.mockRejectedValueOnce(new Error("Choose a delimiter"));
    host.request("csv", "/data/table.csv");
    await flushPromises();
    expect(wrapper!.text()).toContain("Choose a delimiter");
    expect(wrapper!.find('select[aria-label="Separator"]').exists()).toBe(true);
    host.inspection.columns = ["time", "value"];
    await click("Read CSV settings");
    expect(host.inspect.mock.calls.at(-1)![1]).toMatchObject({
        csvLayout: "matrix",
        dtype: "float64"
    });
});
