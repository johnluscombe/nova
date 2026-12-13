import { mount } from "@vue/test-utils";
// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { defineComponent, nextTick, ref } from "vue";
import { useEditorPreview } from "../../../src/composables/useEditorPreview";

let cleanup: (() => void) | undefined;
afterEach(() => {
    cleanup?.();
    vi.unstubAllGlobals();
});

/**
 * Mount navigation before supplying the viewport, matching a lazily rendered
 * dialog portal.
 *
 * @returns Mount navigation before supplying the viewport, matching a lazily
 * rendered dialog portal.
 */
async function preview() {
    const disconnect = vi.fn(),
        observe = vi.fn(),
        unobserve = vi.fn();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            callback: (
                entries: { contentRect: { width: number; height: number } }[]
            ) => void;
            constructor(
                callback: (
                    entries: {
                        contentRect: { width: number; height: number };
                    }[]
                ) => void
            ) {
                this.callback = callback;
            }
            observe(element: HTMLElement) {
                observe(element);
                this.callback([{ contentRect: { width: 300, height: 200 } }]);
            }
            unobserve = unobserve;
            disconnect = disconnect;
        }
    );
    const viewport = ref<HTMLDivElement>();
    const width = ref(2000),
        height = ref(4000);
    let blocked = false;
    let navigation!: ReturnType<typeof useEditorPreview>;
    const wrapper = mount(
        defineComponent({
            setup() {
                navigation = useEditorPreview(
                    viewport,
                    width,
                    height,
                    () => blocked
                );
                return () => null;
            }
        })
    );
    cleanup = () => wrapper.unmount();
    expect(observe).not.toHaveBeenCalled();
    const element = document.createElement("div");
    const capture = vi.fn(),
        release = vi.fn();
    element.setPointerCapture = capture;
    element.hasPointerCapture = vi.fn(() => true);
    element.releasePointerCapture = release;
    viewport.value = element;
    await nextTick();
    return {
        navigation,
        capture,
        release,
        width,
        height,
        observe,
        element,
        setBlocked: (value: boolean) => {
            blocked = value;
        }
    };
}

test("late-mounted portrait viewports fit the whole image and zoom preserves the pointed source position", async () => {
    const {
        navigation: nav,
        width,
        height,
        observe,
        element
    } = await preview();
    expect(observe).toHaveBeenCalledWith(element);
    expect(parseFloat(nav.canvasStyle.value.width)).toBeCloseTo(92);
    expect(parseFloat(nav.canvasStyle.value.height)).toBeCloseTo(184);
    expect(parseFloat(nav.canvasStyle.value.top)).toBeCloseTo(8);
    const sourceX =
        (170 - parseFloat(nav.canvasStyle.value.left)) /
        parseFloat(nav.canvasStyle.value.width);
    nav.changeZoom(2, 170, 100);
    expect(
        (170 - parseFloat(nav.canvasStyle.value.left)) /
            parseFloat(nav.canvasStyle.value.width)
    ).toBeCloseTo(sourceX);
    nav.actualSize();
    expect(parseFloat(nav.canvasStyle.value.width)).toBeCloseTo(2000);
    expect(parseFloat(nav.canvasStyle.value.height)).toBeCloseTo(4000);
    expect([width.value, height.value]).toEqual([2000, 4000]);
    nav.fit();
    expect(nav.zoom.value).toBe(1);
    expect(nav.panMode.value).toBe(false);
});

test("preview pan is explicit, resets with Fit, and cannot interrupt an editing gesture", async () => {
    const { navigation: nav, capture, release, setBlocked } = await preview();
    nav.changeZoom(2);
    const before = parseFloat(nav.canvasStyle.value.top);
    const event = {
        button: 0,
        pointerId: 1,
        clientX: 150,
        clientY: 100,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn()
    };
    const down = event as unknown as PointerEvent;
    const move = { ...event, clientY: 140 } as unknown as PointerEvent;
    nav.startPan(down);
    expect(capture).not.toHaveBeenCalled();
    nav.panMode.value = true;
    nav.startPan(down);
    nav.movePan(move);
    expect(parseFloat(nav.canvasStyle.value.top)).toBeCloseTo(before + 40);
    nav.endPan(move);
    expect(release).toHaveBeenCalledWith(1);
    setBlocked(true);
    nav.changeZoom(4);
    expect(nav.zoom.value).toBe(2);
    setBlocked(false);
    nav.fit();
    expect(nav.panMode.value).toBe(false);
});
