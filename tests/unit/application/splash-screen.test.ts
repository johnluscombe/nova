import { EventEmitter } from "node:events";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

const { windows } = vi.hoisted(() => ({ windows: [] as unknown[] }));

vi.mock("electron", () => ({
    BrowserWindow: class extends EventEmitter {
        destroyed = false;
        visible = false;
        webContents = Object.assign(new EventEmitter(), {
            isDestroyed: () => this.destroyed
        });
        position: number[] = [];
        url = "";
        options: Record<string, unknown>;

        constructor(options: Record<string, unknown> = {}) {
            super();
            this.options = options;
            windows.push(this);
        }
        getBounds() {
            return { x: 100, y: 50, width: 1000, height: 600 };
        }
        setPosition(...position: number[]) {
            this.position = position;
        }
        isVisible() {
            return this.visible;
        }
        isDestroyed() {
            return this.destroyed;
        }
        showInactive() {
            this.visible = true;
        }
        destroy() {
            this.destroyed = true;
            this.emit("closed");
        }
        async loadURL(url: string) {
            this.url = url;
        }
    }
}));

import { BrowserWindow } from "electron";
import { createSplashScreen } from "../../../src-electron/splash-screen";

const assets = path.resolve("src-electron/electron-assets");
type Splash = BrowserWindow & {
    url: string;
    position: number[];
    options: Record<string, unknown>;
};

beforeEach(() => {
    windows.length = 0;
});

test("shows during startup and releases its listeners when the main renderer is ready", () => {
    const main = new BrowserWindow();
    const splash = createSplashScreen(main, assets, null) as Splash;

    expect(splash.position).toEqual([300, 150]);
    expect(splash.options.webPreferences).toEqual({
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
    });
    splash.emit("ready-to-show");
    expect(splash.isVisible()).toBe(true);

    main.emit("ready-to-show");
    expect(splash.isDestroyed()).toBe(true);
    expect(main.listenerCount("closed")).toBe(0);
    expect(main.webContents.listenerCount("did-fail-load")).toBe(0);
});

test.each(["did-fail-load", "render-process-gone"])(
    "dismisses on main renderer %s",
    event => {
        const main = new BrowserWindow();
        const splash = createSplashScreen(main, assets, null);
        main.webContents.emit(event);
        expect(splash.isDestroyed()).toBe(true);
    }
);

test("dismisses when the main window closes", () => {
    const main = new BrowserWindow();
    const splash = createSplashScreen(main, assets, null);
    main.destroy();
    expect(splash.isDestroyed()).toBe(true);
});

test("includes both classification banners as escaped text", () => {
    const splash = createSplashScreen(new BrowserWindow(), assets, {
        label: "S//<script>&\"'",
        background: "#ff0000",
        foreground: "#ffffff"
    }) as Splash;
    const html = decodeURIComponent(splash.url.split(",").slice(1).join(","));

    expect(html.match(/class="classification"/g)).toHaveLength(2);
    expect(html).toContain("SECRET//&lt;script&gt;&amp;&quot;&#39;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Nova Imagery");
    expect(html).toContain("data:image/png;base64,");
});

test("uses static branded artwork without a progress animation or startup copy", () => {
    const splash = createSplashScreen(
        new BrowserWindow(),
        assets,
        null
    ) as Splash;
    const html = decodeURIComponent(splash.url.split(",").slice(1).join(","));

    expect(html).toContain('alt="Nova Imagery"');
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("{{artwork}}");
    expect(html).not.toContain("progressbar");
    expect(html).not.toContain("animation:");
    expect(html).not.toContain("Preparing your workspace");
    expect(html).not.toContain("Version ");
});
