import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nextTick } from "vue";
import VideoView from "../../../src/components/video/VideoView.vue";
import { defaultVideoAppearance } from "../../../src/types/video-view";

let wrapper: VueWrapper<InstanceType<typeof VideoView>>;
let resize: (
    entries: { contentRect: { width: number; height: number } }[]
) => void;
const play = vi.fn(),
    pause = vi.fn(),
    load = vi.fn();
const writeClipboard = vi.fn().mockResolvedValue(undefined);
const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    filter: ""
};
const image = {
    name: "movie.webm",
    path: "/movie.webm",
    pluginId: "nova.video",
    pluginName: "Video",
    mediaUrl: "nova-media://video/authorized",
    media: { kind: "video" as const, mimeType: "video/webm" }
};
const button = {
    props: ["label", "disable"],
    emits: ["click"],
    template: `<button :disabled="disable" @click="$emit('click')">{{ label }}<slot /></button>`
};
const slider = {
    name: "QSlider",
    props: ["modelValue", "min", "max", "disable"],
    emits: ["update:modelValue"],
    template: `<input type="range" :min="min" :max="max" :value="modelValue" :disabled="disable" @input="$emit('update:modelValue', Number($event.target.value))" />`
};
const options = {
    name: "VideoPlaybackOptions",
    props: {
        speed: Number,
        loop: Boolean,
        disabled: Boolean,
        compact: Boolean
    },
    emits: ["speed", "loop", "fullscreen"],
    template: "<div />"
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
        play.mockResolvedValue(undefined)
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(load);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        context as unknown as CanvasRenderingContext2D
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
        "data:image/png;base64,cG5n"
    );
    context.getImageData.mockReturnValue({
        data: Uint8ClampedArray.from([12, 34, 56, 128])
    });
    Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: writeClipboard }
    });
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: typeof resize) {
                resize = callback;
            }
            observe() {
                resize([{ contentRect: { width: 640, height: 360 } }]);
            }
            disconnect() {}
        }
    );
});
afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, "clipboard");
    Reflect.deleteProperty(document, "fullscreenElement");
});

/**
 * Exercise the player API exposed to the workspace's frame capture action.
 *
 * @param adjusted - Adjusted used by capture frame.
 * @returns Exercise the player API exposed to the workspace's frame capture
 * action.
 */
function captureFrame(adjusted?: boolean) {
    const api = wrapper.vm as unknown as {
        captureFrame: (adjusted?: boolean) => { png: string; time: number };
    };
    return api.captureFrame(adjusted);
}

/**
 * Mount a real player controller with deterministic media readiness and
 * viewport geometry.
 *
 * @param props - Component inputs supplied by its owning view.
 * @returns Mount a real player controller with deterministic media readiness
 * and viewport geometry.
 */
async function player(props: Record<string, unknown> = {}) {
    wrapper = mount(VideoView, {
        props: { image, ...props },
        global: {
            stubs: {
                QBtn: button,
                QSlider: slider,
                QSpinner: true,
                QMenu: { template: "<div><slot /></div>" },
                VideoPlaybackOptions: options
            }
        }
    });
    const video = wrapper.get("video");
    metadata(video.element, {
        readyState: 2,
        videoWidth: 320,
        videoHeight: 180,
        duration: 125,
        paused: true
    });
    const stage = wrapper.get(".video-stage");
    stage.element.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 640,
        bottom: 360,
        width: 640,
        height: 360,
        toJSON() {}
    });
    Object.defineProperty(stage.element, "setPointerCapture", {
        value: vi.fn()
    });
    await video.trigger("loadedmetadata");
    await nextTick();
    return { video, stage };
}

/**
 * Define readonly browser media properties as if supplied by a codec.
 *
 * @param video - Video used by metadata.
 * @param values - Selected values in their original numerical or setting
 * representation.
 */
function metadata(video: HTMLVideoElement, values: Record<string, unknown>) {
    for (const [key, value] of Object.entries(values)) {
        Object.defineProperty(video, key, { configurable: true, value });
    }
}

/**
 * Dispatch browser pointer fields that jsdom's generic Event does not provide.
 *
 * @param type - Requested numerical or operation type.
 * @param values - Selected values in their original numerical or setting
 * representation.
 */
async function pointer(type: string, values: Record<string, number>) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries(values)) {
        Object.defineProperty(event, key, { value });
    }
    wrapper.get(".video-stage").element.dispatchEvent(event);
    await nextTick();
}

test("metadata readiness, live buffering and hour-long timestamps are represented accurately", async () => {
    const { video } = await player();
    expect(wrapper.emitted("metadata")?.[0]).toEqual([
        { width: 320, height: 180, duration: 125 }
    ]);
    metadata(video.element, { readyState: 0 });
    await video.trigger("loadedmetadata");
    expect(wrapper.emitted("metadata")).toHaveLength(1);
    metadata(video.element, { readyState: 1, videoWidth: 0 });
    await video.trigger("loadedmetadata");
    expect(wrapper.get('[role="alert"]').text()).toContain(
        "no supported video track"
    );
    metadata(video.element, {
        videoWidth: 320,
        duration: Infinity,
        buffered: { length: 1, end: () => 4000 },
        currentTime: 3661
    });
    await video.trigger("durationchange");
    await video.trigger("timeupdate");
    expect(wrapper.emitted("metadata")?.at(-1)).toEqual([
        { width: 320, height: 180, duration: null }
    ]);
    expect(wrapper.findAll(".video-time").map(node => node.text())).toEqual([
        "1:01:01",
        "1:06:40"
    ]);
});

test("playback, seek, volume, rate and minimized state remain independent per player", async () => {
    const { video } = await player({ speed: 1.5 });
    expect(video.element.playbackRate).toBe(1.5);
    await wrapper.get('button[aria-label="Play video"]').trigger("click");
    await flushPromises();
    expect(play).toHaveBeenCalledOnce();
    metadata(video.element, { paused: false });
    await video.trigger("playing");
    await wrapper.get('button[aria-label="Pause video"]').trigger("click");
    expect(pause).toHaveBeenCalled();
    const position = wrapper
        .findAllComponents({ name: "QSlider" })
        .find(node => node.attributes("aria-label") === "Video position")!;
    position.vm.$emit("update:modelValue", 42);
    await nextTick();
    expect(video.element.currentTime).toBe(42);
    position.vm.$emit("update:modelValue", null);
    await nextTick();
    expect(video.element.currentTime).toBe(42);
    await wrapper.get('button[aria-label="Mute video"]').trigger("click");
    expect(video.element.muted).toBe(true);
    await wrapper.get('input[aria-label="Video volume"]').setValue("0.4");
    expect(video.element.volume).toBe(0.4);
    expect(video.element.muted).toBe(false);
    await wrapper.setProps({ speed: 2, minimized: true } as Partial<
        InstanceType<typeof VideoView>["$props"]
    >);
    expect(video.element.playbackRate).toBe(2);
    expect(pause).toHaveBeenCalled();
});

test("media and playback errors can be dismissed and retried", async () => {
    const { video } = await player();
    play.mockRejectedValueOnce(new Error("codec failed"));
    await wrapper.get('button[aria-label="Play video"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain(
        "could not be decoded"
    );
    metadata(video.element, { error: { code: 2 } });
    await video.trigger("error");
    expect(wrapper.get('[role="alert"]').text()).toContain(
        "source file is still available"
    );
    await wrapper
        .findAll("button")
        .find(node => node.text() === "Retry")!
        .trigger("click");
    expect(load).toHaveBeenCalled();
    expect(wrapper.text()).toContain("Loading video");
    await video.trigger("error");
    await wrapper.get('[aria-label="Dismiss video error"]').trigger("click");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
});

test("keyboard, wheel and pointer panning emit bounded source-relative navigation", async () => {
    const { stage } = await player({ navigation: { x: 0.5, y: 0.5, zoom: 2 } });
    for (const key of [
        "+",
        "=",
        "-",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "0",
        "Home"
    ]) {
        await stage.trigger("keydown", { key });
    }
    expect(wrapper.emitted("navigation")).toHaveLength(9);
    expect(wrapper.emitted("navigation")?.at(-1)).toEqual([
        { x: 0.5, y: 0.5, zoom: 1 }
    ]);
    await stage.trigger("keydown", { key: "+", ctrlKey: true });
    await stage.trigger("keydown", { key: "unhandled" });
    expect(wrapper.emitted("navigation")).toHaveLength(9);
    await stage.trigger("keydown", { key: " " });
    expect(play).toHaveBeenCalled();
    await pointer("wheel", { deltaY: -100, clientX: 320, clientY: 180 });
    expect(
        (wrapper.emitted("navigation")!.at(-1)![0] as { zoom: number }).zoom
    ).toBeGreaterThan(2);
    await pointer("pointerdown", {
        button: 0,
        pointerId: 1,
        clientX: 320,
        clientY: 180
    });
    await pointer("pointermove", { pointerId: 1, clientX: 448, clientY: 180 });
    expect(wrapper.emitted("navigation")?.at(-1)).toEqual([
        { x: 0.4, y: 0.5, zoom: 2 }
    ]);
    await pointer("pointerup", { pointerId: 1 });
    await wrapper.setProps({ navigation: { x: 0, y: 1, zoom: 32 } } as Partial<
        InstanceType<typeof VideoView>["$props"]
    >);
    await stage.trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.emitted("navigation")?.at(-1)).toEqual([
        { x: 0, y: 1, zoom: 32 }
    ]);
});

test("eyedropper samples rendered colors, pins and copies them, and handles unreadable frames", async () => {
    const { stage, video } = await player({ inspect: true });
    await pointer("pointermove", { pointerId: 1, clientX: 320, clientY: 180 });
    expect(wrapper.get(".video-color").text()).toContain("#0C2238");
    await stage.trigger("click", { clientX: 320, clientY: 180 });
    expect(wrapper.get(".video-color").text()).toContain("Color pinned");
    await wrapper.get(".video-color button").trigger("click");
    await flushPromises();
    expect(writeClipboard).toHaveBeenCalledWith("#0C2238");
    expect(wrapper.get(".video-color").text()).toContain("Copied");
    await stage.trigger("click", { clientX: 320, clientY: 180 });
    await pointer("pointermove", { pointerId: 1, clientX: -1, clientY: -1 });
    expect(wrapper.find(".video-color").exists()).toBe(false);
    context.drawImage.mockImplementationOnce(() => {
        throw new Error("tainted");
    });
    await pointer("pointermove", { pointerId: 1, clientX: 320, clientY: 180 });
    expect(wrapper.find(".video-color").exists()).toBe(false);
    await video.trigger("timeupdate");
    expect(wrapper.find(".video-color").exists()).toBe(true);
    await stage.trigger("pointerleave");
    expect(wrapper.find(".video-color").exists()).toBe(false);
    await wrapper.setProps({ inspect: false } as Partial<
        InstanceType<typeof VideoView>["$props"]
    >);
});

test("frame capture uses source resolution and display transforms while enforcing decode and size limits", async () => {
    const { video } = await player({
        appearance: {
            ...defaultVideoAppearance(),
            rotation: 90,
            flipX: true,
            flipY: true
        }
    });
    expect(captureFrame()).toEqual({
        png: "data:image/png;base64,cG5n",
        time: 0
    });
    expect(context.rotate).toHaveBeenLastCalledWith(Math.PI / 2);
    expect(context.scale).toHaveBeenLastCalledWith(-1, -1);
    captureFrame(false);
    expect(context.rotate).toHaveBeenLastCalledWith(0);
    expect(context.scale).toHaveBeenLastCalledWith(1, 1);
    metadata(video.element, { readyState: 1 });
    expect(() => captureFrame()).toThrow("Wait for a decoded");
    metadata(video.element, {
        readyState: 2,
        videoWidth: 16385,
        videoHeight: 1
    });
    expect(() => captureFrame()).toThrow("supported image size");
    metadata(video.element, { videoWidth: 9000, videoHeight: 9000 });
    expect(() => captureFrame()).toThrow("supported image size");
});

test("compact controls forward options and fullscreen operates on the complete player", async () => {
    await player();
    const enter = vi.fn().mockResolvedValue(undefined),
        exit = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(wrapper.element, "requestFullscreen", {
        value: enter
    });
    Object.defineProperty(document, "exitFullscreen", {
        configurable: true,
        value: exit
    });
    let controls = wrapper.findComponent({ name: "VideoPlaybackOptions" });
    controls.vm.$emit("speed", 0.75);
    controls.vm.$emit("loop", true);
    controls.vm.$emit("fullscreen");
    await flushPromises();
    expect(wrapper.emitted("speed")?.at(-1)).toEqual([0.75]);
    expect(wrapper.emitted("loop")?.at(-1)).toEqual([true]);
    expect(enter).toHaveBeenCalledOnce();
    resize([{ contentRect: { width: 300, height: 200 } }]);
    await nextTick();
    expect(wrapper.find('[aria-label="More playback options"]').exists()).toBe(
        true
    );
    controls = wrapper.findComponent({ name: "VideoPlaybackOptions" });
    expect(controls.props("compact")).toBe(true);
    Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        value: wrapper.element
    });
    controls.vm.$emit("fullscreen");
    await flushPromises();
    expect(exit).toHaveBeenCalledOnce();
});
