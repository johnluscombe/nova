import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { createScenario, chooseFile, clickRibbon } from "./helpers";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import path from "node:path";

/** Set the rate through the accessible ribbon popup's slider. */
async function setPlaybackSpeed(page: Page) {
    await page
        .getByRole("button", { name: "Playback speed", exact: true })
        .click();
    await page
        .getByRole("slider", { name: "Playback speed slider", exact: true })
        .focus();
    await page.keyboard.press("End");
    for (let i = 0; i < 10; i++) {
        await page.keyboard.press("ArrowLeft");
    }
    await page.keyboard.press("Escape");
}

/** Generate a synthetic moving color chart using the same bundled browser media encoder. */
async function recordVideo(mime: string): Promise<string> {
    if (!MediaRecorder.isTypeSupported(mime)) {
        throw new Error(`The test encoder does not support ${mime}`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext("2d")!;
    const stream = canvas.captureStream(20);
    const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: 150_000
    });
    const chunks: Blob[] = [];
    const result = new Promise<string>((resolve, reject) => {
        recorder.ondataavailable = event => {
            if (event.data.size) {
                chunks.push(event.data);
            }
        };
        recorder.onerror = () =>
            reject(new Error("Test video encoding failed."));
        recorder.onstop = async () => {
            const bytes = new Uint8Array(
                await new Blob(chunks, { type: mime }).arrayBuffer()
            );
            resolve(
                btoa(
                    Array.from(bytes, byte => String.fromCharCode(byte)).join(
                        ""
                    )
                )
            );
        };
    });
    recorder.start();
    let frame = 0;
    const timer = setInterval(() => {
        context.fillStyle = "navy";
        context.fillRect(0, 0, 160, 90);
        context.fillStyle = "yellow";
        context.fillRect((frame++ * 4) % 140, 20, 20, 50);
    }, 50);
    await new Promise(resolve => setTimeout(resolve, 1200));
    clearInterval(timer);
    recorder.stop();
    stream.getTracks().forEach(track => track.stop());
    return result;
}

for (const [extension, mime] of [
    ["webm", "video/webm;codecs=vp8"],
    ["mp4", "video/mp4;codecs=avc1.42E01E"],
    ["m4v", "video/mp4;codecs=avc1.42E01E"],
    ["mov", "video/mp4;codecs=avc1.42E01E"],
    ["mkv", "video/webm;codecs=vp8"]
]) {
    test(`${extension} video streams, plays, seeks, saves and reopens in a scenario`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        const scenario = await createScenario(application, page, profile);
        const file = path.join(profile, `movie.${extension}`);
        const base64 = await page.evaluate(recordVideo, mime!);
        await writeFile(file, Buffer.from(base64, "base64"));
        if (
            process.env.NOVA_GENERATE_VIDEO_EXAMPLES === "1" &&
            ["mp4", "webm"].includes(extension!)
        ) {
            const directory = path.resolve("examples/data/video");
            await mkdir(directory, { recursive: true });
            await writeFile(
                path.join(directory, `moving-chart.${extension}`),
                Buffer.from(base64, "base64")
            );
        }
        await chooseFile(application, file);
        await clickRibbon(page, "Add Image");
        const video = page.getByLabel(`Video movie.${extension}`, {
            exact: true
        });
        await expect(video).toBeVisible();
        await expect
            .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
            .toBeGreaterThanOrEqual(2);
        expect(
            await video.evaluate((el: HTMLVideoElement) => [
                el.videoWidth,
                el.videoHeight
            ])
        ).toEqual([160, 90]);
        await page.getByRole("tab", { name: "Video", exact: true }).click();
        await expect(
            page.getByRole("button", { name: "Draw", exact: true })
        ).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Zoom In", exact: true })
        ).toBeEnabled();
        await page
            .getByRole("button", { name: "Metadata", exact: true })
            .click();
        await expect(
            page.getByRole("complementary", { name: "Image metadata" })
        ).toContainText("Duration (seconds)");
        await page
            .getByRole("button", { name: "Metadata", exact: true })
            .click();
        await video.evaluate((el: HTMLVideoElement) => el.play());
        await expect
            .poll(() =>
                video.evaluate((el: HTMLVideoElement) => el.currentTime)
            )
            .toBeGreaterThan(0.1);
        await video.evaluate((el: HTMLVideoElement) => {
            el.pause();
            el.currentTime = 0.5;
        });
        await expect
            .poll(() =>
                video.evaluate((el: HTMLVideoElement) => el.currentTime)
            )
            .toBeCloseTo(0.5, 1);
        await setPlaybackSpeed(page);
        expect(
            await video.evaluate((el: HTMLVideoElement) => el.playbackRate)
        ).toBe(1.5);
        await page
            .getByRole("group", { name: "Playback", exact: true })
            .getByRole("button", { name: "Loop", exact: true })
            .click();
        expect(await video.evaluate((el: HTMLVideoElement) => el.loop)).toBe(
            true
        );
        const output = path.join(profile, `saved.${extension}`);
        await application.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, output);
        await clickRibbon(page, "Save");
        await expect
            .poll(async () =>
                (await readFile(output).catch(() => Buffer.alloc(0))).equals(
                    Buffer.from(base64, "base64")
                )
            )
            .toBe(true);
        await clickRibbon(page, "Close");
        await chooseFile(application, scenario);
        await clickRibbon(page, "Open");
        await expect(video).toBeVisible();
        await expect
            .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
            .toBeGreaterThanOrEqual(2);
        expect(await video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(
            true
        );
    });
}

test("unsupported video codecs show a dismissible player error", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await createScenario(application, page, profile);
    const file = path.join(profile, "unsupported.mp4");
    await writeFile(
        file,
        Buffer.concat([
            Buffer.from("0000001866747970", "hex"),
            Buffer.alloc(128)
        ])
    );
    await chooseFile(application, file);
    await clickRibbon(page, "Add Image");
    await expect(
        page.getByRole("article", { name: "unsupported.mp4", exact: true })
    ).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
        "codec may not be supported"
    );
    await expect(
        page.getByRole("button", { name: "Retry", exact: true })
    ).toBeVisible();
    await page
        .getByRole("button", { name: "Dismiss video error", exact: true })
        .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
});

test("ribbon playback controls follow the active video and retain independent window preferences", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await createScenario(application, page, profile);
    await chooseFile(
        application,
        path.resolve("examples/data/video/moving-chart.webm")
    );
    await clickRibbon(page, "Add Image");
    const first = page.getByRole("article", {
        name: "moving-chart.webm",
        exact: true
    });
    await page.getByRole("tab", { name: "Video", exact: true }).click();
    const playback = page.getByRole("group", { name: "Playback", exact: true });
    await setPlaybackSpeed(page);
    await playback.getByRole("button", { name: "Loop", exact: true }).click();
    await expect
        .poll(() =>
            first
                .locator("video")
                .evaluate((el: HTMLVideoElement) => [el.playbackRate, el.loop])
        )
        .toEqual([1.5, true]);
    await expect(
        first.getByLabel("Playback speed", { exact: true })
    ).toHaveCount(0);

    await chooseFile(
        application,
        path.resolve("examples/data/video/moving-chart.mp4")
    );
    await clickRibbon(page, "Add Image");
    const second = page.getByRole("article", {
        name: "moving-chart.mp4",
        exact: true
    });
    await expect(second.locator("video")).toBeVisible();
    await page.getByRole("tab", { name: "Video", exact: true }).click();
    await playback
        .getByRole("button", { name: "Playback speed", exact: true })
        .click();
    await expect(
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("Escape");
    await expect(
        playback.getByRole("button", { name: "Loop", exact: true })
    ).toHaveAttribute("aria-pressed", "false");
    await first
        .locator(".widget-titlebar")
        .click({ position: { x: 30, y: 12 } });
    await playback
        .getByRole("button", { name: "Playback speed", exact: true })
        .click();
    await expect(
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveAttribute("aria-valuenow", "1.5");
    await page.keyboard.press("Escape");
    await expect(
        playback.getByRole("button", { name: "Loop", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect
        .poll(() =>
            second
                .locator("video")
                .evaluate((el: HTMLVideoElement) => [el.playbackRate, el.loop])
        )
        .toEqual([1, false]);
});
