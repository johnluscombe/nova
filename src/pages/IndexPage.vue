<template>
    <q-page class="workspace-page">
        <WorkspaceRibbon
            :busy="busy"
            :has-workspace="!!workspaceDocument"
            :plugin-status="pluginStatus"
            :image-context="imageContext"
            :has-active-widget="hasActiveWidget"
            :has-slice-image="hasSliceImage"
            :has-active-statistics="hasActiveStatistics"
            :axes-active="axesActive"
            :pixel-values-active="pixelValuesActive"
            :slice-mode-active="sliceModeActive"
            :crop-state="cropState"
            :region-state="regionState"
            :scaling-state="scalingState"
            @new-workspace="newWorkspace"
            @open-workspace="openWorkspace()"
            @save-workspace="saveWorkspace"
            @open-image="openImage()"
            @color-scale="workspace?.openColorScale()"
            @save-image="workspace?.saveImage()"
            @export-numerical="workspace?.exportNumerical($event)"
            @settings="settingsOpen = true"
            @about="aboutOpen = true"
            @help="openHelp"
            @plugin-action="runPluginAction"
            @metadata="workspace?.toggleMetadata()"
            @axes="workspace?.toggleAxes()"
            @pixel-values="workspace?.togglePixelValues()"
            @statistics="workspace?.toggleStatistics()"
            @histogram="workspace?.showHistograms()"
            @crop="workspace?.toggleCrop()"
            @measure="workspace?.measure($event)"
            @polygon="workspace?.togglePolygon()"
            @manage-polygons="workspace?.managePolygons()"
            @clear-region="workspace?.clearRegion()"
            @slice="workspace?.toggleSlice()"
            @attach-metadata="workspace?.attachMetadata()"
            @zoom="workspace?.zoomImage($event)"
            @compare="workspace?.compareImages()"
            @arrange-windows="workspace?.arrangeWindows($event)"
            @video-adjust="workspace?.adjustVideo()"
            @capture-frame="workspace?.captureVideoFrame()"
            @edit-history="workspace?.moveEditHistory($event)"
            @edit-image="workspace?.editImage($event)"
            @transform="workspace?.transformImage($event)"
            @scaling="workspace?.setScaling($event)" />
        <DataImportDialog />
        <SettingsDialog
            v-model="settingsOpen"
            :plugin-status="pluginStatus"
            @plugins-saved="pluginStatus = $event" />
        <AboutDialog v-model="aboutOpen" />
        <PluginActionDialog
            v-if="actionConfiguration"
            :configuration="actionConfiguration"
            @answer="answerConfiguration" />
        <PluginProgressDialog
            :progress="actionConfiguration ? null : pluginProgress"
            :cancelling="pluginCancelling"
            @cancel="cancelPluginAction" />
        <q-dialog
            :model-value="!!actionMessage"
            @update:model-value="actionMessage = ''">
            <q-card class="nova-dialog-card">
                <q-card-section class="nova-dialog-body">
                    <NotificationMessage :text="actionMessage" />
                </q-card-section>
                <q-card-actions align="right">
                    <q-btn flat label="OK" @click="actionMessage = ''" />
                </q-card-actions>
            </q-card>
        </q-dialog>
        <main class="workspace-content" :aria-busy="busy">
            <div
                v-if="
                    error ||
                    (pluginStatus &&
                        (!hasImageDecoders || pluginStatus.errors.length) &&
                        !pluginNoticeDismissed)
                "
                class="workspace-info">
                <q-banner
                    v-if="error"
                    class="bg-red-1 text-negative q-mb-sm shadow-3"
                    inline-actions
                    role="alert">
                    <NotificationMessage :text="error" />
                    <template #action>
                        <q-btn
                            flat
                            dense
                            round
                            icon="close"
                            aria-label="Dismiss error"
                            @click="error = ''" />
                    </template>
                </q-banner>
                <q-banner
                    v-if="
                        pluginStatus &&
                        (!hasImageDecoders || pluginStatus.errors.length) &&
                        !pluginNoticeDismissed
                    "
                    class="bg-blue-1 shadow-3"
                    inline-actions>
                    <div v-if="!hasImageDecoders">
                        Install an image plugin to enable Add Image.
                    </div>
                    <div class="text-caption image-path">
                        Plugin folder: {{ pluginStatus.directory }}
                    </div>
                    <div
                        v-for="issue in pluginStatus.errors"
                        :key="issue"
                        class="text-negative">
                        <NotificationMessage :text="issue" />
                    </div>
                    <div class="text-caption">
                        Restart Nova Imagery after installing or changing a
                        plugin.
                    </div>
                    <template #action>
                        <q-btn
                            flat
                            dense
                            round
                            icon="close"
                            aria-label="Dismiss plugin notice"
                            @click="pluginNoticeDismissed = true" />
                    </template>
                </q-banner>
            </div>
            <ProcessingChain
                v-if="processingChain && processingChainOpen"
                :products="processingChain.products"
                :selected="selectedProcessingProduct"
                :name="processingChain.title"
                @close="processingChainOpen = false"
                @select="openProcessingProduct" />
            <ImageWorkspace
                @active-change="hasActiveWidget = $event"
                @image-context-change="imageContext = $event"
                @region-change="regionState = $event"
                @crop-change="cropState = $event"
                @statistics-change="hasActiveStatistics = $event"
                @slice-change="hasSliceImage = $event"
                @slice-mode-change="sliceModeActive = $event"
                @pixel-values-change="pixelValuesActive = $event"
                @axes-change="axesActive = $event"
                @scaling-change="scalingState = $event"
                @scaling-error="error = $event"
                @metadata-error="error = $event"
                @numerical-exported="
                    actionMessage = `Numerical data exported to ${$event}`
                "
                :key="workspaceSession"
                ref="workspace"
                @change="saveLayout" />
        </main>
    </q-page>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import type { PluginActionValues } from "@nova/plugin-sdk";
import type { PluginProcessingChain } from "@nova/plugin-sdk";
import type { PluginActionProgress } from "@nova/plugin-sdk";
import type { ImagePluginStatus } from "../types/image";
import type {
    ImageContext,
    ImageWorkspaceAPI,
    SavedImageWindow
} from "../types/workspace";
import type { WorkspaceInfo } from "../types/workspace-document";
import AboutDialog from "@/components/application/AboutDialog.vue";
import NotificationMessage from "@/components/application/NotificationMessage.vue";
import PluginActionDialog from "@/components/application/PluginActionDialog.vue";
import PluginProgressDialog from "@/components/application/PluginProgressDialog.vue";
import SettingsDialog from "@/components/application/SettingsDialog.vue";
import WorkspaceRibbon from "@/components/application/WorkspaceRibbon.vue";
import DataImportDialog from "@/components/data-import/DataImportDialog.vue";
import ImageWorkspace from "@/components/workspace/ImageWorkspace.vue";
import ProcessingChain from "@/components/workspace/ProcessingChain.vue";
import { activeWorkspace as workspaceDocument } from "@/composables/useWorkspace";
import type {} from "@/types/help";
import type { HostedActionDialog as ActionConfiguration } from "@/types/plugin-ui";
import type { RegionState } from "@/types/region";
import type { ScalingState } from "@/types/scaling";

const scalingState = ref<ScalingState>({
    options: [],
    value: "amplitude",
    loading: false
});

const processingChain = ref<PluginProcessingChain | null>(null);
const processingChainOpen = ref(false);
const selectedProcessingProduct = ref("");
const actionConfiguration = ref<ActionConfiguration | null>(null);

let resolveConfiguration:
    | ((values: PluginActionValues | null) => void)
    | undefined;

const pluginProgress = ref<(PluginActionProgress & { title: string }) | null>(
    null
);

const pluginCancelling = ref(false);
let pluginInvocationStarted = false;
const actionMessage = ref("");
const settingsOpen = ref(false);
const aboutOpen = ref(false);
const busy = ref(false);
const error = ref("");
const workspace = ref<ImageWorkspaceAPI>();
const sliceModeActive = ref(false);
const pixelValuesActive = ref(false);
const axesActive = ref(false);
const cropState = ref({ available: false, active: false });

const regionState = ref<RegionState>({
    available: false,
    drawing: false,
    selected: false
});

const hasSliceImage = ref(false);
const hasActiveWidget = ref(false);
const hasActiveStatistics = ref(false);
const workspaceSession = ref(0);
const pluginNoticeDismissed = ref(false);
const pluginStatus = ref<ImagePluginStatus | null>(null);
const imageContext = ref<ImageContext>({ available: false, scientific: false });
let saves: Promise<void> = Promise.resolve();
let saveFailure: unknown;
let stopFlushListener: (() => void) | undefined;
let stopIdentityListener: (() => void) | undefined;
let closing = false;

const hasImageDecoders = computed(
    () =>
        pluginStatus.value?.plugins.some(
            plugin =>
                plugin.extensions.length ||
                plugin.filenamePrefixes?.length ||
                plugin.filenames?.length
        ) ?? false
);

/**
 * Open a stage independently while leaving the navigator pinned.
 *
 * @param id - Stable identifier of the target window, item, or request.
 */
async function openProcessingProduct(id: string) {
    const product = processingChain.value?.products.find(
        product => product.id === id
    );
    if (!product || busy.value) {
        return;
    }
    selectedProcessingProduct.value = id;
    if (!workspace.value?.focusImage(product.path)) {
        await openImage(product.path);
    }
}

/**
 * Finish the per-invocation form without touching plugin preferences.
 *
 * @param values - Selected values in their original numerical or setting
 * representation.
 */
function answerConfiguration(values: PluginActionValues | null) {
    actionConfiguration.value = null;
    resolveConfiguration?.(values);
    resolveConfiguration = undefined;
}

/** Cancel the running operation without queuing behind document processing. */
async function cancelPluginAction() {
    pluginCancelling.value = true;
    if (!pluginInvocationStarted) {
        return;
    }
    try {
        if (!(await window.images!.cancelRibbonAction())) {
            pluginCancelling.value = false;
        }
    } catch (cause) {
        pluginCancelling.value = false;

        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to cancel processing.";
    }
}

/** Open the bundled manual and report failures in the workspace. */
async function openHelp() {
    try {
        if (!window.help) {
            throw new Error("Open Help in the Nova Imagery desktop app.");
        }

        await window.help.open();
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to open the user manual.";
    }
}

/**
 * Execute a declared plugin action and surface its result or failure in
 * the workspace UI.
 *
 * @param pluginId - Identifier of the installed plugin owning the source or
 * action.
 * @param actionId - Identifier of the plugin action to invoke.
 */
async function runPluginAction(pluginId: string, actionId: string) {
    if (!window.images || busy.value) {
        return;
    }

    const button = pluginStatus.value?.plugins
        .find(plugin => plugin.id === pluginId)
        ?.ribbon?.tabs.flatMap(tab =>
            tab.groups.flatMap(group => group.buttons)
        )
        .find(button => button.id === actionId);
    pluginCancelling.value = false;
    pluginInvocationStarted = false;

    pluginProgress.value = button?.progress
        ? {
              title: button.label,
              percent: 0,
              message: "Preparing processing…"
          }
        : null;
    busy.value = true;
    error.value = "";

    try {
        await nextTick();
        await flushLayout();
        if (pluginCancelling.value) {
            return;
        }
        pluginInvocationStarted = true;

        // Electron IPC needs a plain snapshot rather than Vue's reactive proxy.
        const activeImage = imageContext.value.activeImage;
        const result = await window.images.executeRibbonAction(
            pluginId,
            actionId,
            activeImage ? { ...activeImage } : null,
            progress => {
                if (pluginProgress.value) {
                    pluginProgress.value = {
                        ...pluginProgress.value,
                        ...progress
                    };
                }
            },
            config =>
                new Promise(resolve => {
                    actionConfiguration.value = config;
                    resolveConfiguration = resolve;
                })
        );

        if (result.cancelled) {
            return;
        }

        if (result.message) {
            actionMessage.value = result.message;
        }

        if (result.processingChain) {
            processingChain.value = result.processingChain;
            processingChainOpen.value = true;
            selectedProcessingProduct.value =
                result.processingChain.products.find(
                    product => product.path === activeImage?.path
                )?.id ??
                result.processingChain.products.at(-1)?.id ??
                "";
        }
        if (result.outputFiles?.length) {
            busy.value = false;
            await openImage(result.outputFiles);
        }
    } catch (cause) {
        error.value =
            cause instanceof Error ? cause.message : "Plugin action failed.";
    } finally {
        answerConfiguration(null);
        pluginProgress.value = null;
        pluginCancelling.value = false;
        pluginInvocationStarted = false;
        busy.value = false;
    }
}

/**
 * Refresh installed plugin status and report decoder discovery failures.
 */
async function loadPlugins() {
    if (!window.images) {
        return;
    }

    busy.value = true;
    error.value = "";

    try {
        pluginStatus.value = await window.images.plugins();
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to load image plugins.";
    } finally {
        busy.value = false;
    }
}

/**
 * Send the latest window layout for persistence and track pending save
 * failures.
 *
 * @param windows - Reactive image windows owned by the current workspace.
 */
function saveLayout(windows: SavedImageWindow[]) {
    const document = workspaceDocument.value;

    if (!document) {
        return;
    }

    // Send immediately; Electron serializes and finishes pending writes before closing.
    const request = window.workspace.saveWorkspace(
        document.path,
        windows,
        document.documentId
    );

    saves = Promise.all([saves, request])
        .then(() => {
            saveFailure = undefined;
        })
        .catch(cause => {
            saveFailure = cause;

            error.value =
                cause instanceof Error
                    ? cause.message
                    : "Unable to save workspace.";
        });
}

/**
 * Persist pending layout changes before switching documents or closing the
 * application.
 */
async function flushLayout() {
    if (workspaceDocument.value && workspace.value) {
        saveLayout(workspace.value.snapshot());
    }

    await saves;

    if (saveFailure) {
        throw saveFailure;
    }
}

/**
 * Advertise copy semantics for supported native file drops when document
 * actions are available.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function allowFileDrop(event: DragEvent) {
    event.preventDefault();

    if (event.dataTransfer) {
        event.dataTransfer.dropEffect = busy.value ? "none" : "copy";
    }
}

/**
 * Resolve native dropped-file paths and route workspace files and imagery
 * to their import workflows.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
async function dropFiles(event: DragEvent) {
    event.preventDefault();

    if (busy.value || !event.dataTransfer?.files.length) {
        return;
    }

    error.value = "";

    try {
        const paths = Array.from(
            event.dataTransfer.files,
            file => window.images?.pathForFile(file) ?? ""
        );

        if (paths.some(file => !file)) {
            throw new Error("Unable to read dropped file paths.");
        }

        const workspaces = paths.filter(file => /\.nova$/i.test(file));

        if (workspaces.length > 1) {
            throw new Error("Drop one workspace at a time.");
        }

        if (workspaces[0]) {
            if (!(await openWorkspace(workspaces[0]))) {
                return;
            }
        }

        if (error.value) {
            return;
        }

        const images = paths.filter(file => !/\.nova$/i.test(file));

        if (images.length) {
            if (!workspaceDocument.value) {
                throw new Error(
                    "Open or create a workspace before opening images."
                );
            }

            await openImage(images);
        }
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to open dropped files.";
    }
}

/**
 * Import selected images, creating loading widgets and reconciling
 * progress with final results.
 *
 * @param paths - Local source paths selected for this operation.
 */
async function openImage(paths?: string | string[]) {
    if (!workspaceDocument.value || busy.value) {
        return;
    }

    busy.value = true;
    error.value = "";

    const loading = new Map<string, number>();

    try {
        if (!window.images) {
            throw new Error("Open images in the Nova Imagery desktop app.");
        }

        const result = await window.images.importFiles(update => {
            if (update.status === "loading" && update.image) {
                const id = workspace.value?.add(update.image, true);

                if (id !== undefined) {
                    loading.set(update.key, id);
                }
            } else if (update.status === "ready" && update.image) {
                const id = loading.get(update.key);

                if (id !== undefined) {
                    workspace.value?.complete(id, update.image);
                } else {
                    workspace.value?.add(update.image);
                }
            } else if (update.status === "error") {
                const id = loading.get(update.key);

                if (id !== undefined) {
                    workspace.value?.fail(
                        id,
                        update.error ?? "Unable to open image."
                    );
                }
            }
        }, paths);

        error.value = result.errors.join("\n");
    } catch (cause) {
        error.value =
            cause instanceof Error ? cause.message : "Unable to open image.";

        for (const id of loading.values()) {
            workspace.value?.fail(id, error.value);
        }
    } finally {
        busy.value = false;
    }
}

/**
 * Replace the workspace with saved windows and complete their asynchronous
 * restoration.
 *
 * @param opened - Result of opening the requested source or workspace.
 */
async function showWorkspace(opened: WorkspaceInfo) {
    processingChain.value = null;
    processingChainOpen.value = false;
    workspaceSession.value++;
    workspaceDocument.value = opened;
    await nextTick();
    workspace.value?.hydrate(opened.workspace ?? []);

    if (opened.workspace?.some(widget => widget.loading)) {
        await window.workspace.loadImages(update => {
            if (update.image) {
                workspace.value?.complete(update.id, update.image);
            } else {
                workspace.value?.fail(
                    update.id,
                    update.error ?? "Unable to restore image."
                );
            }
        });
    }
}

/**
 * Flush the current layout and request a fresh untitled workspace.
 */
async function newWorkspace() {
    busy.value = true;
    error.value = "";

    try {
        if (!window.workspace) {
            throw new Error(
                "Use the Nova Imagery desktop app to create workspaces."
            );
        }

        await flushLayout();

        const created = await window.workspace.create();

        if (created) {
            await showWorkspace(created);
        }
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to create workspace.";
    } finally {
        busy.value = false;
    }
}

/**
 * Flush pending changes and open a selected or supplied workspace path.
 *
 * @param filePath - Local source path; source data is not modified unless
 * explicitly stated.
 * @returns Flush pending changes and open a selected or supplied workspace
 * path.
 */
async function openWorkspace(filePath?: string) {
    busy.value = true;
    error.value = "";

    try {
        if (!window.workspace) {
            throw new Error("Open workspaces in the Nova Imagery desktop app.");
        }

        await flushLayout();

        const opened = await window.workspace.open(filePath);

        if (opened) {
            await showWorkspace(opened);
            return true;
        }
        return false;
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to open workspace.";
        return false;
    } finally {
        busy.value = false;
    }
}

/** Save the current layout to a selected workspace file, preserving all open windows. */
async function saveWorkspace() {
    if (busy.value || !workspaceDocument.value) {
        return;
    }
    busy.value = true;
    error.value = "";
    try {
        await flushLayout();
        const saved = await window.workspace.save(
            workspaceDocument.value.documentId
        );
        if (saved) {
            workspaceDocument.value = saved;
        }
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to save workspace.";
    } finally {
        busy.value = false;
    }
}

/**
 * Save Workspace uses the standard document shortcut without triggering image
 * Save.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
function saveWorkspaceKey(event: KeyboardEvent) {
    if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "s" &&
        !document.querySelector(".q-dialog")
    ) {
        event.preventDefault();
        void saveWorkspace();
    }
}

onMounted(async () => {
    stopIdentityListener = window.workspace?.onIdentityChanged?.(info => {
        workspaceDocument.value = info;
    });
    stopFlushListener = window.workspace?.onFlushRequested(() => {
        if (closing) {
            return;
        }
        closing = true;
        void flushLayout()
            .then(() => window.workspace.confirmClose())
            .catch(cause => {
                error.value = `Unable to save before closing: ${cause instanceof Error ? cause.message : String(cause)}`;
            })
            .finally(() => {
                closing = false;
            });
    });
    await loadPlugins();

    if (!window.workspace) {
        return;
    }

    busy.value = true;

    try {
        const restored = await window.workspace.restoreLast();

        if (restored) {
            await showWorkspace(restored);
        }
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "Unable to restore workspace.";
        if (!workspaceDocument.value) {
            try {
                const fresh = await window.workspace.create();
                if (fresh) {
                    await showWorkspace(fresh);
                }
            } catch (fallback) {
                error.value += `\nUnable to start an untitled workspace: ${fallback instanceof Error ? fallback.message : String(fallback)}`;
            }
        }
    } finally {
        busy.value = false;
    }
});

onBeforeUnmount(() => {
    stopFlushListener?.();
    stopIdentityListener?.();
});

onMounted(() => {
    window.addEventListener("dragover", allowFileDrop);
    window.addEventListener("drop", dropFiles);
});

onBeforeUnmount(() => {
    window.removeEventListener("dragover", allowFileDrop);
    window.removeEventListener("drop", dropFiles);
});

onMounted(() => window.addEventListener("keydown", saveWorkspaceKey));
onBeforeUnmount(() => window.removeEventListener("keydown", saveWorkspaceKey));
</script>

<style scoped>
.workspace-page {
    background: var(--nova-workspace);
    height: calc(100dvh - 36px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.workspace-content {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: row;
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

.image-path {
    overflow-wrap: anywhere;
}

.workspace-info {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    text-align: left;
    z-index: 100000;
    width: min(560px, calc(100% - 32px));
    max-height: calc(100% - 24px);
    overflow: auto;
    overflow-wrap: anywhere;
}
</style>
