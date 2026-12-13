import { mount, flushPromises } from "@vue/test-utils";
// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { activeWorkspace } from "../../../src/composables/useWorkspace.ts";
import MainLayout from "../../../src/layouts/MainLayout.vue";
import type { WindowState } from "../../../src/types/window-controls.ts";
import type { VueWrapper } from "@vue/test-utils";
import type { Component } from "vue";

const container = { template: "<div><slot /></div>" };
const stubs: Record<string, Component> = Object.fromEntries(
    [
        "QLayout",
        "QHeader",
        "QToolbar",
        "QSpace",
        "QPageContainer",
        "QBanner",
        "RouterView"
    ].map(name => [name, container])
);

stubs.QBtn = {
    emits: ["click"],
    template: "<button @click=\"$emit('click')\"><slot /></button>"
};

let wrapper: VueWrapper<InstanceType<typeof MainLayout>> | undefined;

afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    delete window.windowControls;
    activeWorkspace.value = null;
});

/**
 * Mount the title-bar layout with isolated native window-control mocks.
 *
 * @returns Mount the title-bar layout with isolated native window-control
 * mocks.
 */
function mountLayout() {
    wrapper = mount(MainLayout, { global: { stubs } });

    return wrapper;
}

function controls() {
    let publish: (state: WindowState) => void = () => {};
    const unsubscribe = vi.fn();
    const api = {
        platform: "win32",
        openDeveloperTools: vi.fn(async () => {}),
        getState: vi.fn(async () => ({ maximized: false, fullscreen: false })),
        minimize: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
        toggleMaximize: vi.fn(async () => ({
            maximized: true,
            fullscreen: false
        })),
        onStateChanged: vi.fn((callback: (state: WindowState) => void) => {
            publish = callback;

            return unsubscribe;
        })
    };

    window.windowControls = api;

    return {
        api,
        unsubscribe,
        publish: (state: WindowState) => publish(state)
    };
}

test("Windows controls dispatch actions, reflect native state and unsubscribe on unmount", async () => {
    const { api, publish, unsubscribe } = controls();
    const layout = mountLayout();

    await flushPromises();
    await layout.get('[aria-label="Minimize window"]').trigger("click");
    await layout.get('[aria-label="Maximize window"]').trigger("click");
    publish({ maximized: true, fullscreen: false });
    await flushPromises();
    expect(layout.find('[aria-label="Restore window"]').exists()).toBe(true);
    await layout.get('[aria-label="Restore window"]').trigger("click");
    await layout.get('[aria-label="Close window"]').trigger("click");
    expect(api.minimize).toHaveBeenCalledOnce();
    expect(api.toggleMaximize).toHaveBeenCalledTimes(2);
    expect(api.close).toHaveBeenCalledOnce();
    layout.unmount();
    wrapper = undefined;
    expect(unsubscribe).toHaveBeenCalledOnce();
});

test("native API failures show feedback and subsequent actions clear it", async () => {
    const { api } = controls();

    api.getState.mockRejectedValueOnce(new Error("Native state unavailable"));

    const layout = mountLayout();

    await flushPromises();
    expect(layout.get('[role="alert"]').text()).toContain(
        "Unable to update the window"
    );
    await layout.get('[aria-label="Minimize window"]').trigger("click");
    await flushPromises();
    expect(layout.find('[role="alert"]').exists()).toBe(false);
});

test("macOS title spacing follows full-screen state and omits custom controls", async () => {
    const { api, publish } = controls();

    api.platform = "darwin";

    const mac = mountLayout();

    await flushPromises();
    expect(mac.find('[aria-label="Window controls"]').exists()).toBe(false);
    expect(mac.get(".nova-toolbar").classes()).not.toContain(
        "nova-toolbar-mac-fullscreen"
    );
    publish({ maximized: false, fullscreen: true });
    await flushPromises();
    expect(mac.get(".nova-toolbar").classes()).toContain(
        "nova-toolbar-mac-fullscreen"
    );
    publish({ maximized: false, fullscreen: false });
    await flushPromises();
    expect(mac.get(".nova-toolbar").classes()).not.toContain(
        "nova-toolbar-mac-fullscreen"
    );
    mac.unmount();
    delete window.windowControls;

    const browser = mountLayout();

    await flushPromises();
    expect(browser.find('[aria-label="Window controls"]').exists()).toBe(false);
});

test("a late state response after unmount does not update a destroyed layout", async () => {
    const { api, unsubscribe } = controls();
    let resolve: (state: WindowState) => void = () => {};

    api.getState.mockImplementationOnce(
        () =>
            new Promise<WindowState>(done => {
                resolve = done;
            })
    );

    const layout = mountLayout();

    layout.unmount();
    wrapper = undefined;
    resolve({ maximized: true, fullscreen: false });
    await flushPromises();
    expect(unsubscribe).toHaveBeenCalledOnce();
});
