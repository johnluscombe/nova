import { test, expect } from "vitest";
import { ref } from "vue";
import {
    defaultVideoAppearance,
    isVideoAppearance,
    videoSourcePoint,
    videoFilter
} from "../../../src/types/video-view";
import { useVideoHistory } from "../../../src/composables/useVideoHistory";
import type { ImageWindow } from "../../../src/types/image-window";

test("video sample coordinates invert rotation and source reflections", () => {
    const view = defaultVideoAppearance();
    expect(videoSourcePoint(0.2, 0.3, view)).toEqual({ x: 0.2, y: 0.3 });
    expect(videoSourcePoint(0.2, 0.3, { ...view, rotation: 90 })).toEqual({
        x: 0.3,
        y: 0.8
    });
    expect(videoSourcePoint(0.2, 0.3, { ...view, rotation: 180 })).toEqual({
        x: 0.8,
        y: 0.7
    });
    expect(videoSourcePoint(0.2, 0.3, { ...view, rotation: 270 })).toEqual({
        x: 0.7,
        y: 0.2
    });
    expect(
        videoSourcePoint(0.2, 0.3, {
            ...view,
            rotation: 90,
            flipX: true,
            flipY: true
        })
    ).toEqual({ x: 0.7, y: 1 - 0.8 });
});

test("video appearance bounds reject unsafe saved values and use the same filters for frame capture", () => {
    const view = defaultVideoAppearance();
    expect(isVideoAppearance(view)).toBe(true);
    for (const change of [
        { rotation: 45 },
        { brightness: Infinity },
        { opacity: -1 },
        { saturation: 201 },
        { effect: "url(https://example.com)" },
        { flipX: 1 }
    ]) {
        expect(isVideoAppearance({ ...view, ...change })).toBe(false);
    }
    expect(
        videoFilter({ ...view, brightness: 150, effect: "sepia" })
    ).toContain("brightness(150%)");
    expect(videoFilter({ ...view, effect: "sepia" })).toContain("sepia(1)");
});

test("video history accepts restored reactive settings, stays per window and clears redo on a branch", () => {
    const first = ref({
        videoAppearance: defaultVideoAppearance()
    } as ImageWindow).value;
    const second = ref({
        videoAppearance: defaultVideoAppearance()
    } as ImageWindow).value;
    const history = useVideoHistory();
    history.change(first, { ...first.videoAppearance!, rotation: 90 });
    expect(first.videoAppearance?.rotation).toBe(90);
    history.move(first, "undo");
    expect(first.videoAppearance?.rotation).toBe(0);
    expect(history.state(first).canRedo).toBe(true);
    expect(history.state(second).canUndo).toBe(false);
    history.move(first, "redo");
    expect(first.videoAppearance?.rotation).toBe(90);
    history.move(first, "undo");
    history.change(first, { ...first.videoAppearance!, effect: "grayscale" });
    expect(history.state(first).canRedo).toBe(false);
    history.clear();
    expect(history.state(first).canUndo).toBe(false);
});
