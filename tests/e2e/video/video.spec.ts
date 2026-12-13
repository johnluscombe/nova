import { writeFile, readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { createWorkspace, chooseFile, clickRibbon } from "../support/helpers";
import type { Locator, Page } from "@playwright/test";

/**
 * Set the rate through the player's accessible popup slider.
 *
 * @param page - Playwright page displaying the application under test.
 * @param player - Player used by set playback speed.
 */
async function setPlaybackSpeed(page: Page, player: Locator) {
    await player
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
    await expect(
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveCount(0);
}

/**
 * Generate a synthetic moving color chart using the same bundled browser media
 * encoder.
 *
 * @param mime - Mime used by record video.
 * @returns Generated a synthetic moving color chart using the same bundled
 * browser media encoder.
 */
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
    test(`${extension} video streams, plays, seeks, saves and reopens in a workspace`, async ({
        application,
        profile
    }) => {
        const page = await application.firstWindow();
        const workspace = await createWorkspace(application, page, profile);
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

        const widget = page.getByRole("article", {
            name: `movie.${extension}`,
            exact: true
        });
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
        await setPlaybackSpeed(page, widget);

        expect(
            await video.evaluate((el: HTMLVideoElement) => el.playbackRate)
        ).toBe(1.5);

        await widget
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
        await clickRibbon(page, "Export");
        await expect
            .poll(async () =>
                (await readFile(output).catch(() => Buffer.alloc(0))).equals(
                    Buffer.from(base64, "base64")
                )
            )
            .toBe(true);
        // Reopen from disk to verify persistence beyond the current widget state.
        await clickRibbon(page, "New");
        await chooseFile(application, workspace);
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

    await createWorkspace(application, page, profile);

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

test("window playback controls retain independent video preferences", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);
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

    const playback = first.getByRole("group", {
        name: "Playback",
        exact: true
    });

    await expect(
        page
            .getByRole("region", { name: "Workspace ribbon" })
            .getByRole("button", { name: "Playback speed", exact: true })
    ).toHaveCount(0);

    await setPlaybackSpeed(page, first);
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
    ).toBeVisible();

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

    // Focusing the titlebar activates the target even when another window overlaps it.
    await second.locator(".widget-titlebar").focus();

    await expect(second).toHaveClass(/active/);

    await page.getByRole("tab", { name: "Video", exact: true }).click();

    // A second player must start with its own defaults rather than inheriting the first player's controls.
    const secondPlayback = second.getByRole("group", {
        name: "Playback",
        exact: true
    });

    await secondPlayback
        .getByRole("button", { name: "Playback speed", exact: true })
        .click();

    await expect(
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveAttribute("aria-valuenow", "1");

    await page.keyboard.press("Escape");

    await expect(
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveCount(0);
    await expect(
        secondPlayback.getByRole("button", { name: "Loop", exact: true })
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
        page.getByRole("slider", { name: "Playback speed slider", exact: true })
    ).toHaveCount(0);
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

test("narrow players keep volume visible and collapse secondary controls", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();

    await createWorkspace(application, page, profile);
    await chooseFile(
        application,
        path.resolve("examples/data/video/moving-chart.webm")
    );
    await clickRibbon(page, "Add Image");

    const widget = page.getByRole("article", {
        name: "moving-chart.webm",
        exact: true
    });

    await expect(
        widget.getByRole("button", { name: "Playback speed", exact: true })
    ).toBeEnabled();

    await setPlaybackSpeed(page, widget);

    const resize = widget.getByRole("button", {
        name: "Resize moving-chart.webm with arrow keys",
        exact: true
    });

    for (let i = 0; i < 5; i++) {
        await resize.press("Shift+ArrowLeft");
    }

    const more = widget.getByRole("button", {
        name: "More playback options",
        exact: true
    });

    await expect(more).toBeVisible();
    await expect(
        widget.getByRole("slider", { name: "Video volume", exact: true })
    ).toBeVisible();
    await expect(
        widget.getByRole("button", { name: "Mute video", exact: true })
    ).toBeVisible();
    await expect(
        widget.getByRole("button", { name: "Loop", exact: true })
    ).toHaveCount(0);

    const controls = widget.getByRole("group", {
        name: "Playback",
        exact: true
    });

    expect(
        await controls.evaluate(el => el.scrollWidth <= el.clientWidth)
    ).toBe(true);

    await more.click();
    await page.getByRole("button", { name: "Loop", exact: true }).click();
    await expect
        .poll(() =>
            widget
                .locator("video")
                .evaluate((el: HTMLVideoElement) => [el.playbackRate, el.loop])
        )
        .toEqual([1.5, true]);
    await page.keyboard.press("Escape");

    await expect(page.locator(".playback-options.compact")).toHaveCount(0);

    for (let i = 0; i < 5; i++) {
        await resize.press("Shift+ArrowRight");
    }

    await expect(more).toHaveCount(0);
    await expect(
        widget.getByRole("button", { name: "Loop", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
});
