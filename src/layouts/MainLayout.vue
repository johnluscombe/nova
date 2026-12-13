<template>
    <q-layout view="lHh Lpr lFf">
        <q-header class="nova-titlebar">
            <q-toolbar
                class="nova-toolbar"
                :class="{
                    'nova-toolbar-mac': isMac,
                    'nova-toolbar-mac-fullscreen': isMac && fullscreen,
                    'nova-toolbar-windows': isWindows
                }">
                <img
                    v-if="isWindows"
                    class="titlebar-logo"
                    :src="titlebarLogo"
                    alt=""
                    draggable="false" />
                <span class="text-caption workspace-name" :title="windowTitle">
                    {{ windowTitle }}
                </span>
                <q-space />
                <div
                    v-if="controls && !isMac"
                    class="window-controls"
                    role="group"
                    aria-label="Window controls">
                    <q-btn
                        flat
                        square
                        dense
                        :icon="isWindows ? undefined : 'remove'"
                        :ripple="!isWindows"
                        aria-label="Minimize window"
                        title="Minimize"
                        @click="runWindowAction(() => controls!.minimize())">
                        <svg
                            v-if="isWindows"
                            viewBox="0 0 10 10"
                            aria-hidden="true">
                            <path d="M0 5.5h10" />
                        </svg>
                    </q-btn>
                    <q-btn
                        flat
                        square
                        dense
                        :icon="
                            isWindows
                                ? undefined
                                : maximized
                                  ? 'filter_none'
                                  : 'crop_square'
                        "
                        :ripple="!isWindows"
                        :aria-label="
                            maximized ? 'Restore window' : 'Maximize window'
                        "
                        :title="maximized ? 'Restore' : 'Maximize'"
                        @click="
                            runWindowAction(() => controls!.toggleMaximize())
                        ">
                        <svg
                            v-if="isWindows"
                            viewBox="0 0 10 10"
                            aria-hidden="true">
                            <path
                                v-if="maximized"
                                d="M2.5 2.5v-2h7v7h-2 M.5 2.5h7v7h-7z" />
                            <path v-else d="M.5.5h9v9h-9z" />
                        </svg>
                    </q-btn>
                    <q-btn
                        flat
                        square
                        dense
                        :icon="isWindows ? undefined : 'close'"
                        :ripple="!isWindows"
                        class="window-close"
                        aria-label="Close window"
                        title="Close"
                        @click="runWindowAction(() => controls!.close())">
                        <svg
                            v-if="isWindows"
                            viewBox="0 0 10 10"
                            aria-hidden="true">
                            <path d="M.5.5l9 9m0-9l-9 9" />
                        </svg>
                    </q-btn>
                </div>
            </q-toolbar>
            <div v-if="policy.application" ref="classificationTop">
                <ClassificationBanner
                    :marking="policy.application"
                    scope="Application" />
            </div>
        </q-header>
        <q-page-container>
            <q-banner
                v-if="windowError"
                class="bg-red-1 text-negative"
                role="alert">
                {{ windowError }}
            </q-banner>
            <router-view />
        </q-page-container>
        <q-footer v-if="policy.application" class="classification-footer">
            <div ref="classificationBottom">
                <ClassificationBanner
                    :marking="policy.application"
                    scope="Application" />
            </div>
        </q-footer>
    </q-layout>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import ClassificationBanner from "@/components/classification/ClassificationBanner.vue";
import { activeWorkspace } from "@/composables/useWorkspace";
import { DEFAULT_CLASSIFICATION_POLICY } from "@/types/classification";
import type { WindowState } from "@/types/window-controls";

const policy = window.classificationPolicy ?? DEFAULT_CLASSIFICATION_POLICY;
const classificationTop = ref<HTMLElement>();
const classificationBottom = ref<HTMLElement>();
let classificationObserver: ResizeObserver | undefined;
const controls = window.windowControls;
const isMac = controls?.platform === "darwin";
const isWindows = controls?.platform === "win32";
const titlebarLogo = `${import.meta.env.BASE_URL}icons/nova-32.png`;
const maximized = ref(false);
const fullscreen = ref(false);
const windowError = ref("");
let unsubscribe: (() => void) | undefined;
let mounted = false;

const windowTitle = computed(() => {
    if (activeWorkspace.value) {
        return `${activeWorkspace.value.name} - Nova Imagery`;
    }
    return "Nova Imagery";
});

/**
 * Apply native window state to title-bar spacing and controls.
 *
 * @param state - Current or persisted state being validated or applied.
 */
const updateState = (state: WindowState) => {
    maximized.value = state.maximized;
    fullscreen.value = state.fullscreen;
};

/**
 * Invoke a native title-bar action and surface failures in the application
 * layout.
 *
 * @param action - Requested application or window action.
 */
async function runWindowAction(action: () => Promise<unknown>) {
    windowError.value = "";

    try {
        await action();
    } catch {
        windowError.value = "Unable to update the window. Please try again.";
    }
}

onMounted(async () => {
    mounted = true;
    if (policy.application) {
        const measure = () => {
            document.documentElement.style.setProperty(
                "--nova-classification-top-height",
                `${classificationTop.value?.getBoundingClientRect().height ?? 0}px`
            );
            document.documentElement.style.setProperty(
                "--nova-classification-bottom-height",
                `${classificationBottom.value?.getBoundingClientRect().height ?? 0}px`
            );
        };

        measure();
        classificationObserver = new ResizeObserver(measure);
        if (classificationTop.value) {
            classificationObserver.observe(classificationTop.value);
        }
        if (classificationBottom.value) {
            classificationObserver.observe(classificationBottom.value);
        }
    }

    if (!controls) {
        return;
    }

    unsubscribe = controls.onStateChanged(updateState);
    await runWindowAction(async () => {
        const state = await controls.getState();

        if (mounted) {
            updateState(state);
        }
    });
});

onBeforeUnmount(() => {
    mounted = false;
    classificationObserver?.disconnect();
    document.documentElement.style.removeProperty(
        "--nova-classification-top-height"
    );
    document.documentElement.style.removeProperty(
        "--nova-classification-bottom-height"
    );
    unsubscribe?.();
});
</script>

<style scoped>
.classification-footer {
    z-index: 10000;
}

.nova-titlebar {
    z-index: 10000;
    background: var(--nova-titlebar);
}

.nova-toolbar {
    height: var(--nova-titlebar-height);
    min-height: var(--nova-titlebar-height);
    padding-right: 0;
    -webkit-app-region: drag;
    app-region: drag;
    user-select: none;
}

.window-controls {
    display: flex;
    align-self: stretch;
    margin-left: 24px;
    -webkit-app-region: no-drag;
    app-region: no-drag;
}

.nova-toolbar-mac {
    /* Leave room for macOS's native close, minimize, and fullscreen buttons. */
    padding-left: 88px;
    padding-right: 16px;
}

.nova-toolbar-mac-fullscreen {
    padding-left: 16px;
}

.window-controls :deep(.q-btn) {
    width: 46px;
    border-radius: 0;
}

.nova-toolbar-windows .workspace-name {
    text-align: left;
    font-family: "Segoe UI", sans-serif;
}

.titlebar-logo {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    margin-right: 8px;
    object-fit: contain;
}

.nova-toolbar-windows .window-controls {
    margin-left: 0;
    flex-shrink: 0;
}

.nova-toolbar-windows .window-controls :deep(.q-btn) {
    min-height: var(--nova-titlebar-height);
    padding: 0;
}

.nova-toolbar-windows .window-controls :deep(.q-btn::before) {
    box-shadow: none;
}

.nova-toolbar-windows .window-controls :deep(.q-focus-helper) {
    display: none;
}

.nova-toolbar-windows .window-controls .q-btn:hover {
    background: rgb(255 255 255 / 10%);
}

.nova-toolbar-windows .window-controls .q-btn:focus-visible {
    outline: 1px solid currentColor;
    outline-offset: -3px;
}

.nova-toolbar-windows .window-controls svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
}

.nova-toolbar-windows .window-controls .window-close:hover,
.nova-toolbar-windows .window-controls .window-close:active {
    background: #c42b1c;
    color: white;
}

.window-close:hover,
.window-close:focus-visible {
    background: #c42b1c;
    color: white;
}

.workspace-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
