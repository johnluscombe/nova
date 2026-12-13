<template>
    <iframe
        ref="frame"
        class="plugin-ui-frame"
        :title="configuration.title + ' options'"
        sandbox="allow-scripts"
        :src="configuration.uiUrl" />
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import type { PluginActionValues } from "@nova/plugin-sdk";
import type { HostedActionDialog } from "@/types/plugin-ui";

/** Deadline for the sandboxed plugin UI to complete its startup handshake. */
const PLUGIN_UI_STARTUP_TIMEOUT_MS = 10_000;

const props = defineProps<{ configuration: HostedActionDialog }>();

const emit = defineEmits<{
    draft: [values: PluginActionValues];
    checked: [checked: boolean];
    busy: [busy: boolean];
    error: [message: string];
    submit: [];
    cancel: [];
}>();

const frame = ref<HTMLIFrameElement | null>(null);
const token = crypto.randomUUID();

let revision = 0;
let busy = false;
let disposed = false;
let startupTimer: ReturnType<typeof setTimeout>;

/**
 * Reply only to this sandboxed frame, never to another browsing context.
 *
 * @param method - Method used by send.
 * @param data - Original payload or numerical data before display conversion.
 * @param id - Stable identifier of the target window, item, or request.
 * @param error - Original failure or readable error message to present.
 */
function send(method: string, data?: unknown, id?: number, error?: string) {
    if (!disposed) {
        frame.value?.contentWindow?.postMessage(
            { novaPluginUI: 1, token, method, data, id, error },
            "*"
        );
    }
}

/**
 * Whitelist UI requests; every preview and final draft is validated by main.
 *
 * @param event - Native event associated with the interaction or IPC request.
 */
async function receive(event: MessageEvent) {
    if (
        disposed ||
        event.source !== frame.value?.contentWindow ||
        event.data?.novaPluginUI !== 1
    ) {
        return;
    }
    const message = event.data;
    if (message.method === "ready") {
        clearTimeout(startupTimer);
        const configuration = JSON.parse(JSON.stringify(props.configuration));
        delete configuration.uiUrl;
        send("initialize", configuration);
        return;
    }
    if (message.token !== token) {
        return;
    }
    if (message.method === "cancel") {
        emit("cancel");
        return;
    }
    if (message.method === "submit") {
        emit("submit");
        return;
    }
    if (message.method === "values") {
        revision++;
        emit("checked", false);
        emit("draft", message.data);
        return;
    }
    if (
        !["preview", "command"].includes(message.method) ||
        !Number.isSafeInteger(message.id)
    ) {
        return;
    }
    if (busy) {
        send("result", undefined, message.id, "A preview is already running.");
        return;
    }
    const current = message.method === "preview" ? ++revision : revision;
    busy = true;
    if (message.method === "preview") {
        emit("checked", false);
    }
    if (message.method === "preview") {
        emit("draft", message.data?.values);
    }
    emit("busy", true);
    try {
        if (message.method === "command") {
            const result = await window.images!.commandActionConfiguration(
                message.data?.name,
                message.data?.values,
                message.data?.payload
            );
            send("result", result, message.id);
            return;
        }
        const result = await window.images!.previewActionConfiguration(
            message.data?.values,
            message.data?.render === true
        );
        if (!disposed && current === revision) {
            emit("checked", result.ready !== false);
        }
        send("result", result, message.id);
    } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        send("result", undefined, message.id, error);
    } finally {
        busy = false;
        if (!disposed) {
            emit("busy", false);
        }
    }
}

onMounted(() => {
    window.addEventListener("message", receive);
    startupTimer = setTimeout(
        () =>
            emit(
                "error",
                "The plugin interface could not start. Rebuild the plugin UI or update Nova Imagery."
            ),
        PLUGIN_UI_STARTUP_TIMEOUT_MS
    );
});

onBeforeUnmount(() => {
    clearTimeout(startupTimer);
    disposed = true;
    window.removeEventListener("message", receive);
});
</script>

<style scoped>
.plugin-ui-frame {
    display: block;
    width: 100%;
    height: min(65vh, 660px);
    border: 0;
}
</style>
