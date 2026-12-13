// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { defineComponent, nextTick, ref } from "vue";
import { useEditorPreview } from "../../../src/composables/useEditorPreview";

let wrapper: ReturnType<typeof mount> | undefined;
afterEach(() => {
    wrapper?.unmount();
    vi.unstubAllGlobals();
});

/**
 * Mount the composable in its real lifecycle, with a measured portal viewport.
 *
 * @returns Mount the composable in its real lifecycle, with a measured portal
 * viewport.
 */
async function setup() {
    let resize!: ResizeObserverCallback;
    const observe = vi.fn(),
        unobserve = vi.fn(),
        disconnect = vi.fn();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: ResizeObserverCallback) {
                resize = callback;
            }
            observe = observe;
            unobserve = unobserve;
            disconnect = disconnect;
        }
    );
    const viewport = ref<HTMLDivElement>();
    const width = ref(1000),
        height = ref(500),
        blocked = ref(false);
    let navigation!: ReturnType<typeof useEditorPreview>;
    wrapper = mount(
        defineComponent({
            setup() {
                navigation = useEditorPreview(
                    viewport,
                    width,
                    height,
                    () => blocked.value
                );
                return () => null;
            }
        })
    );
    const element = document.createElement("div");
    Object.defineProperties(element, {
        clientWidth: { value: 516 },
        clientHeight: { value: 266 }
    });
    element.getBoundingClientRect = () => ({ left: 10, top: 20 }) as DOMRect;
    const capture = vi.fn(),
        release = vi.fn();
    element.setPointerCapture = capture;
    element.hasPointerCapture = vi.fn(() => true);
    element.releasePointerCapture = release;
    viewport.value = element;
    await nextTick();
    const event = (id = 1, x = 100, y = 100, button = 0) =>
        ({
            pointerId: id,
            clientX: x,
            clientY: y,
            button,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn()
        }) as unknown as PointerEvent;
    return {
        navigation,
        viewport,
        width,
        height,
        blocked,
        element,
        event,
        resize,
        observe,
        unobserve,
        disconnect,
        capture,
        release
    };
}

test("preview fit, native resolution, wheel anchoring and allocation limits", async () => {
    const {
        navigation: n,
        viewport,
        width,
        height,
        blocked,
        resize
    } = await setup();
    expect(n.canvasStyle.value).toMatchObject({
        width: "500px",
        height: "250px",
        left: "8px",
        top: "8px"
    });
    expect(n.renderScale.value).toBe(0.5);
    n.actualSize();
    expect(n.zoom.value).toBe(2);
    expect(n.renderScale.value).toBe(1);
    n.changeZoom(100);
    expect(n.zoom.value).toBe(64);
    n.wheel(
        new WheelEvent("wheel", {
            clientX: 100,
            clientY: 100,
            deltaY: 100,
            cancelable: true
        })
    );
    expect(n.zoom.value).toBeLessThan(64);
    blocked.value = true;
    const zoom = n.zoom.value;
    n.changeZoom(2);
    n.wheel(new WheelEvent("wheel"));
    expect(n.zoom.value).toBe(zoom);
    blocked.value = false;
    n.changeZoom(0);
    expect(n.zoom.value).toBe(1);
    width.value = height.value = 10000;
    n.changeZoom(64);
    expect(n.renderScale.value).toBe(0.2);
    resize([], {} as ResizeObserver);
    resize(
        [{ contentRect: { width: 8, height: 8 } } as ResizeObserverEntry],
        {} as ResizeObserver
    );
    n.changeZoom(2);
    expect(n.zoom.value).toBe(64);
    n.actualSize();
    viewport.value = undefined;
    await nextTick();
    n.wheel(new WheelEvent("wheel"));
});

test("pan captures only the chosen pointer and fit resets navigation", async () => {
    const {
        navigation: n,
        event,
        element,
        viewport,
        unobserve,
        disconnect,
        blocked,
        capture,
        release
    } = await setup();
    n.startPan(event());
    n.movePan(event());
    n.endPan(event());
    expect(capture).not.toHaveBeenCalled();
    n.changeZoom(2);
    n.startPan(event());
    expect(capture).not.toHaveBeenCalled();
    n.panMode.value = true;
    blocked.value = true;
    n.startPan(event());
    blocked.value = false;
    n.startPan(event());
    expect(capture).toHaveBeenCalledWith(1);
    n.movePan(event(2));
    n.endPan(event(2));
    n.movePan(event(1, 10000, -10000));
    expect(n.canvasStyle.value.left).toBe("258px");
    expect(n.canvasStyle.value.top).toBe("-367px");
    n.endPan(event());
    expect(release).toHaveBeenCalledWith(1);
    n.startPan(event(3, 100, 100, 1));
    n.cancelPan();
    n.movePan(event(3));
    n.fit();
    expect(n.zoom.value).toBe(1);
    expect(n.panMode.value).toBe(false);
    viewport.value = document.createElement("div");
    await nextTick();
    expect(unobserve).toHaveBeenCalledWith(element);
    wrapper!.unmount();
    wrapper = undefined;
    expect(disconnect).toHaveBeenCalledOnce();
});

test("keyboard zoom and directional navigation preserve editing shortcuts", async () => {
    const { navigation: n, blocked } = await setup();
    for (const key of [
        "+",
        "=",
        "-",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Home",
        "0",
        "Escape"
    ]) {
        n.changeZoom(2);
        const event = new KeyboardEvent("keydown", { key, cancelable: true });
        n.keyboard(event);
        expect(event.defaultPrevented).toBe(key !== "Escape");
    }
    for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
        const event = new KeyboardEvent("keydown", {
            key: "+",
            [modifier]: true,
            cancelable: true
        });
        n.keyboard(event);
        expect(event.defaultPrevented).toBe(false);
    }
    blocked.value = true;
    n.keyboard(new KeyboardEvent("keydown", { key: "+" }));
});
