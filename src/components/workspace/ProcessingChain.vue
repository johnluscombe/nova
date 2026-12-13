<template>
    <aside class="processing-chain" aria-label="Processing chain">
        <header>
            <div class="heading">
                <strong>Processing chain</strong>
                <button
                    class="close-sidebar"
                    type="button"
                    aria-label="Close processing chain"
                    title="Close processing chain"
                    @click="$emit('close')">
                    ×
                </button>
            </div>
            <span :title="name">{{ name }}</span>
            <small>Select a slide to open its product.</small>
        </header>
        <ol ref="slides" aria-label="Processing slides">
            <li v-for="(product, index) in products" :key="product.id">
                <button
                    type="button"
                    :aria-label="`${index + 1}. ${product.title}`"
                    :aria-current="selected === product.id ? 'step' : undefined"
                    @click="$emit('select', product.id)"
                    @keydown="navigate($event, index)">
                    <span class="slide-number">{{ index + 1 }}</span>
                    <img :src="product.previewDataUrl" alt="" loading="lazy" />
                    <span class="slide-title">{{ product.title }}</span>
                </button>
            </li>
        </ol>
    </aside>
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import type { PluginProcessingProduct } from "@nova/plugin-sdk";

const props = defineProps<{
    products: PluginProcessingProduct[];

    selected: string;

    name: string;
}>();

const emit = defineEmits<{
    select: [id: string];

    close: [];
}>();

const slides = ref<HTMLOListElement>();

/**
 * Select and focus adjacent product slides with arrow keys, Home, or End.
 *
 * @param event - Native event associated with the interaction or IPC request.
 * @param index - Zero-based source or collection index.
 */
async function navigate(event: KeyboardEvent, index: number) {
    const offsets: Record<string, number> = {
        ArrowDown: 1,
        ArrowRight: 1,
        ArrowUp: -1,
        ArrowLeft: -1
    };

    if (
        !(event.key in offsets) &&
        event.key !== "Home" &&
        event.key !== "End"
    ) {
        return;
    }

    event.preventDefault();

    let target;

    if (event.key === "Home") {
        target = 0 as const;
    } else {
        if (event.key === "End") {
            target = props.products.length - 1;
        } else {
            target = Math.max(
                0,
                Math.min(props.products.length - 1, index + offsets[event.key]!)
            );
        }
    }

    emit("select", props.products[target]!.id);
    await nextTick();
    slides.value?.querySelectorAll("button")[target]?.focus();
}
</script>

<style scoped>
.processing-chain {
    flex: 0 0 clamp(125px, 18vw, 190px);
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--nova-panel);
    border-right: 1px solid var(--nova-border);
    color: var(--nova-text);
}

header {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px;
    font-size: 12px;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

button.close-sidebar {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    font-size: 20px;
    line-height: 1;
    background: transparent;
}

header span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--nova-muted);
}

ol {
    list-style: none;
    padding: 0 8px 12px;
    margin: 0;
    overflow-y: auto;
}

li {
    margin-bottom: 8px;
}

button {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 100%;
    padding: 6px;
    border: 2px solid transparent;
    border-radius: 4px;
    background: var(--nova-surface);
    color: inherit;
    text-align: left;
    cursor: pointer;
    font: inherit;
}

button:hover {
    background: var(--nova-hover);
}

button[aria-current="step"] {
    border-color: var(--q-primary);
    background: var(--nova-selected);
}

button:focus-visible {
    outline: 2px solid var(--q-primary);
    outline-offset: 1px;
}

img {
    width: 100%;
    height: 80px;
    object-fit: contain;
    background: #111b27;
}

.slide-number {
    font-size: 10px;
    color: var(--nova-muted);
}

.slide-title {
    font-size: 11px;
    line-height: 1.4;
}
</style>
