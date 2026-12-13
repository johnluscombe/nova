// @vitest-environment jsdom
/* oxlint-disable typescript/unbound-method -- Assertions inspect mocked IPC methods without invoking them. */
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PluginActionPreview } from "@nova/plugin-sdk";
import PluginActionDialog from "../../../src/components/application/PluginActionDialog.vue";
import PluginUIFrame from "../../../src/components/application/PluginUIFrame.vue";
import type { HostedActionDialog } from "../../../src/types/plugin-ui";

const DEBOUNCE_MS = 350;
const STARTUP_MS = 10_000;
const wrappers: VueWrapper[] = [];
const configuration: HostedActionDialog = {
    title: "Configure processing",
    submitLabel: "Process",
    tab: {
        id: "run",
        label: "Run",
        groups: [
            {
                id: "options",
                label: "Options",
                fields: [
                    {
                        key: "size",
                        label: "Size",
                        type: "number",
                        default: 64,
                        min: 1
                    }
                ]
            }
        ]
    }
};
const container = { template: "<div><slot /></div>" };
const controls = {
    QDialog: container,
    QCard: container,
    QCardSection: container,
    QCardActions: container,
    QIcon: true,
    QSpinner: true,
    QBtn: {
        props: ["label", "disable"],
        emits: ["click"],
        template:
            '<button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>'
    }
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("images", {
        previewActionConfiguration: vi
            .fn()
            .mockResolvedValue({ summary: "Ready" }),
        commandActionConfiguration: vi
            .fn()
            .mockResolvedValue({ accepted: true }),
        browsePluginSetting: vi.fn()
    });
});

afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount());
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

/**
 * Mount an isolated plugin frame and expose its actual message boundary.
 * @returns The frame and helpers for authenticated and foreign messages.
 */
function openFrame() {
    const wrapper = mount(PluginUIFrame, {
        attachTo: document.body,
        props: { configuration: { ...configuration, uiUrl: "about:blank" } }
    });
    wrappers.push(wrapper);

    const source = wrapper.get("iframe").element.contentWindow!;
    const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});

    /**
     * Dispatch a protocol message through the actual window listener.
     * @param data - Message payload to deliver.
     * @param sender - Browsing context that sent the message.
     */
    function message(
        data: Record<string, unknown>,
        sender: MessageEventSource = source
    ) {
        window.dispatchEvent(
            new MessageEvent("message", { source: sender, data })
        );
    }

    message({ novaPluginUI: 1, method: "ready" });
    const token = post.mock.calls[0]![0].token as string;

    /**
     * Send an authenticated request through the plugin protocol.
     * @param method - Requested plugin operation.
     * @param data - Operation payload.
     * @param id - Correlation identifier for the response.
     */
    function request(method: string, data?: unknown, id = 1) {
        message({ novaPluginUI: 1, token, method, data, id });
    }

    return { wrapper, source, post, message, request, token };
}

/**
 * Mount a run dialog without Quasar portal dependencies.
 * @param uiUrl - Optional sandboxed plugin UI document.
 * @returns The mounted run dialog and its rendered controls.
 */
function openDialog(uiUrl?: string) {
    const wrapper = mount(PluginActionDialog, {
        props: { configuration: { ...configuration, ...(uiUrl && { uiUrl }) } },
        global: {
            stubs: {
                ...controls,
                PluginSettingsPanel: true,
                PluginUIFrame: true
            }
        }
    });
    wrappers.push(wrapper);
    return wrapper;
}

test("plugin handshake omits the private UI URL and rejects foreign messages", async () => {
    const { wrapper, post, message, request } = openFrame();
    expect(wrapper.get("iframe").attributes("sandbox")).toBe("allow-scripts");
    expect(post.mock.calls[0]![0]).toMatchObject({
        method: "initialize",
        data: configuration
    });
    expect(post.mock.calls[0]![0].data).not.toHaveProperty("uiUrl");

    message({ novaPluginUI: 1, method: "cancel" }, window);
    message({ method: "cancel" });
    message({ novaPluginUI: 1, token: "wrong", method: "cancel" });
    request("unknown");
    request("preview", {}, 1.5);
    expect(wrapper.emitted("cancel")).toBeUndefined();
    expect(window.images!.previewActionConfiguration).not.toHaveBeenCalled();

    request("values", { size: 128 });
    expect(wrapper.emitted("draft")).toEqual([[{ size: 128 }]]);
    request("submit");
    request("cancel");
    expect(wrapper.emitted("submit")).toHaveLength(1);
    expect(wrapper.emitted("cancel")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(STARTUP_MS);
    expect(wrapper.emitted("error")).toBeUndefined();
});

test("sandbox previews reject overlapping work and ignore readiness after edits", async () => {
    let finish!: (value: PluginActionPreview) => void;
    vi.mocked(window.images!.previewActionConfiguration).mockImplementation(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const { wrapper, request, post } = openFrame();

    request("preview", { values: { size: 64 }, render: true });
    request("command", {}, 2);
    expect(post).toHaveBeenLastCalledWith(
        expect.objectContaining({
            id: 2,
            error: "A preview is already running."
        }),
        "*"
    );
    request("values", { size: 128 });
    finish({ summary: "Old result" });
    await flushPromises();
    expect(wrapper.emitted("checked")!.every(event => event[0] === false)).toBe(
        true
    );
    expect(wrapper.emitted("busy")).toEqual([[true], [false]]);

    vi.mocked(window.images!.previewActionConfiguration).mockResolvedValue({
        summary: "Current",
        ready: false
    });
    request("preview", { values: { size: 128 } }, 3);
    await flushPromises();
    expect(wrapper.emitted("checked")!.at(-1)).toEqual([false]);
    vi.mocked(window.images!.previewActionConfiguration).mockResolvedValue({
        summary: "Current"
    });
    request("preview", { values: { size: 128 } }, 4);
    await flushPromises();
    expect(wrapper.emitted("checked")!.at(-1)).toEqual([true]);
});

test("sandbox commands return results and errors without exposing other contexts", async () => {
    const { wrapper, request, post } = openFrame();
    request("command", {
        name: "inspect",
        values: { size: 64 },
        payload: { target: 2 }
    });
    await flushPromises();
    expect(window.images!.commandActionConfiguration).toHaveBeenCalledWith(
        "inspect",
        { size: 64 },
        { target: 2 }
    );
    expect(post).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { accepted: true } }),
        "*"
    );

    for (const cause of [new Error("Command failed"), "Decoder failed"]) {
        vi.mocked(
            window.images!.commandActionConfiguration
        ).mockRejectedValueOnce(cause);
        request("command", {}, 2);
        await flushPromises();
        expect(post).toHaveBeenLastCalledWith(
            expect.objectContaining({
                error: String(cause instanceof Error ? cause.message : cause)
            }),
            "*"
        );
    }
    expect(wrapper.emitted("busy")!.at(-1)).toEqual([false]);
});

test("plugin startup times out, and unmount prevents late replies", async () => {
    const wrapper = mount(PluginUIFrame, { props: { configuration } });
    wrappers.push(wrapper);
    await vi.advanceTimersByTimeAsync(STARTUP_MS);
    expect(wrapper.emitted("error")![0]![0]).toContain("could not start");

    let finish!: (value: PluginActionPreview) => void;
    vi.mocked(window.images!.previewActionConfiguration).mockImplementation(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const frame = openFrame();
    frame.request("preview", { values: { size: 64 } });
    const before = frame.post.mock.calls.length;
    const busyEvents = frame.wrapper.emitted("busy");
    expect(busyEvents).toEqual([[true]]);
    frame.wrapper.unmount();
    finish({ summary: "Late result" });
    await flushPromises();
    frame.request("cancel");
    expect(frame.post).toHaveBeenCalledTimes(before);
    expect(frame.wrapper.emitted("cancel")).toBeUndefined();
    expect(busyEvents).toEqual([[true]]);
});

test("run dialog checks options, renders summary and preview, and submits a copied draft", async () => {
    vi.mocked(window.images!.previewActionConfiguration).mockResolvedValue({
        summary:
            "Size: 64\nA useful note\n:Leading colon\n" +
            "x".repeat(60) +
            ": note\n\n",
        imageDataUrl: "data:image/png;base64,AA=="
    });
    const wrapper = openDialog();
    expect(
        wrapper.findAll("button").at(-1)!.attributes("disabled")
    ).toBeDefined();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(window.images!.previewActionConfiguration).toHaveBeenCalledWith(
        { size: 64 },
        false
    );
    expect(wrapper.get("dt").text()).toBe("Size");
    expect(wrapper.get("dd").text()).toBe("64");
    expect(wrapper.text()).toContain("A useful note");
    expect(wrapper.get("img").attributes("alt")).toContain(
        "processing preview"
    );

    await wrapper.findAll("button")[0]!.trigger("click");
    await flushPromises();
    expect(window.images!.previewActionConfiguration).toHaveBeenLastCalledWith(
        { size: 64 },
        true
    );
    await wrapper.findAll("button").at(-1)!.trigger("click");
    expect(wrapper.emitted("answer")).toEqual([[{ size: 64 }]]);
    await wrapper.findAll("button")[1]!.trigger("click");
    expect(wrapper.emitted("answer")!.at(-1)).toEqual([null]);
});

test("run dialog invalidates edited drafts, reports errors, and ignores old previews", async () => {
    let finish!: (value: PluginActionPreview) => void;
    vi.mocked(window.images!.previewActionConfiguration).mockImplementationOnce(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const wrapper = openDialog();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(wrapper.text()).toContain("Checking options");
    const panel = wrapper.findComponent({ name: "PluginSettingsPanel" });
    panel.vm.$emit("update:modelValue", { size: 0 });
    await wrapper.vm.$nextTick();
    expect(wrapper.get('[role="alert"]').text()).toContain(
        "Invalid value for Size"
    );
    finish({ summary: "Obsolete" });
    await flushPromises();
    expect(wrapper.text()).not.toContain("Obsolete");

    panel.vm.$emit("update:modelValue", { size: 32 });
    vi.mocked(window.images!.previewActionConfiguration).mockRejectedValueOnce(
        new Error("Preview unavailable")
    );
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(wrapper.get('[role="alert"]').text()).toBe("Preview unavailable");
    vi.mocked(window.images!.previewActionConfiguration).mockRejectedValueOnce(
        "String failure"
    );
    await wrapper.findAll("button")[0]!.trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toBe("String failure");
    vi.mocked(window.images!.previewActionConfiguration).mockResolvedValue({
        summary: "Not ready",
        ready: false
    });
    await wrapper.findAll("button")[0]!.trigger("click");
    await flushPromises();
    expect(
        wrapper.findAll("button").at(-1)!.attributes("disabled")
    ).toBeDefined();
});

test("plugin UI events govern host submission and errors without automatic previews", async () => {
    const wrapper = openDialog("about:blank");
    const frame = wrapper.findComponent({ name: "PluginUIFrame" });
    frame.vm.$emit("submit");
    expect(wrapper.emitted("answer")).toBeUndefined();
    frame.vm.$emit("draft", { size: 128 });
    await wrapper.vm.$nextTick();
    frame.vm.$emit("checked", true);
    frame.vm.$emit("busy", true);
    frame.vm.$emit("error", "Interface failed");
    await wrapper.vm.$nextTick();
    expect(wrapper.get('[role="alert"]').text()).toBe("Interface failed");
    frame.vm.$emit("submit");
    expect(wrapper.emitted("answer")).toBeUndefined();
    frame.vm.$emit("busy", false);
    await wrapper.vm.$nextTick();
    frame.vm.$emit("submit");
    expect(wrapper.emitted("answer")).toEqual([[{ size: 128 }]]);
    frame.vm.$emit("cancel");
    expect(wrapper.emitted("answer")!.at(-1)).toEqual([null]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(window.images!.previewActionConfiguration).not.toHaveBeenCalled();
});

test("closing a run dialog discards an in-flight preview", async () => {
    let finish!: (value: PluginActionPreview) => void;
    vi.mocked(window.images!.previewActionConfiguration).mockImplementation(
        () =>
            new Promise(resolve => {
                finish = resolve;
            })
    );
    const wrapper = openDialog();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    wrapper.unmount();
    finish({ summary: "Late" });
    await flushPromises();
    expect(wrapper.emitted("answer")).toBeUndefined();
});
