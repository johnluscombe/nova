<template>
    <a class="skip-link" href="#manual-content" @click.prevent="focusContent">
        Skip to content
    </a>
    <header class="manual-header">
        <a class="brand" href="#getting-started" @click="query = ''">
            <img :src="logo" width="38" height="38" alt="" />
            <span>
                <strong>Nova Imagery</strong>
                <span class="brand-caption">User manual</span>
            </span>
        </a>
        <span class="version">Version {{ version }} · Offline guide</span>
    </header>
    <div class="manual-layout">
        <aside class="sidebar" aria-label="Manual contents">
            <label for="manual-search">Search the manual</label>
            <div class="search-field">
                <input
                    id="manual-search"
                    v-model="query"
                    type="search"
                    placeholder="Find a tool or task…" />
            </div>
            <nav aria-label="Chapters">
                <a
                    v-for="(chapter, index) in chapters"
                    :key="chapter.id"
                    :href="`#${chapter.id}`"
                    :aria-current="
                        !query.trim() && current.id === chapter.id
                            ? 'page'
                            : undefined
                    "
                    @click="query = ''">
                    <span class="chapter-number">
                        {{ String(index + 1).padStart(2, "0") }}
                    </span>
                    {{ chapter.title }}
                </a>
            </nav>
            <p class="sidebar-note">
                Your workspace stays open while you browse Help.
            </p>
        </aside>
        <main id="manual-content" ref="content" tabindex="-1">
            <section
                v-if="query.trim()"
                class="search-results"
                aria-label="Search results">
                <p class="eyebrow">Find your next step</p>
                <h1>Search results</h1>
                <p role="status">
                    {{ results.length }}
                    {{
                        results.length === 1
                            ? "chapter matches"
                            : "chapters match"
                    }}
                    “{{ query.trim() }}”
                </p>
                <div
                    v-for="chapter in results"
                    :key="chapter.id"
                    class="search-result">
                    <h2>
                        <a
                            :href="`#${chapter.id}`"
                            @click="openResult(chapter.id)">
                            {{ chapter.title }}
                        </a>
                    </h2>
                    <p>{{ chapter.summary }}</p>
                </div>
                <p v-if="!results.length">
                    Try a tool name such as “Polygon”, a format such as “SICD”,
                    or a task such as “save”.
                </p>
            </section>
            <article
                v-for="(chapter, index) in chapters"
                :key="chapter.id"
                :hidden="!!query.trim() || chapter.id !== current.id"
                class="chapter">
                <p class="eyebrow">
                    Nova Imagery user manual / Chapter {{ index + 1 }}
                </p>
                <h1>{{ chapter.title }}</h1>
                <p class="chapter-summary">{{ chapter.summary }}</p>
                <!-- HTML is compiled from repository-owned Markdown, never user input. -->
                <div class="chapter-content" v-html="chapter.html"></div>
            </article>
            <nav
                v-if="!query.trim()"
                class="chapter-pagination"
                aria-label="Adjacent chapters">
                <a v-if="previous" :href="`#${previous.id}`">
                    <span>Previous</span>
                    {{ previous.title }}
                </a>
                <a v-if="next" :href="`#${next.id}`">
                    <span>Next</span>
                    {{ next.title }} →
                </a>
            </nav>
            <footer>Nova Imagery · User manual · {{ version }}</footer>
        </main>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { version } from "../package.json";
import logo from "../public/icons/nova-128.png";
import { chapters } from "./content";

const chapterId = ref(location.hash.slice(1));
const query = ref("");
const content = ref<HTMLElement>();

const current = computed(
    () =>
        chapters.find(chapter => chapter.id === chapterId.value) ?? chapters[0]!
);

const position = computed(() => chapters.indexOf(current.value));
const previous = computed(() => chapters[position.value - 1]);
const next = computed(() => chapters[position.value + 1]);

const results = computed(() => {
    const terms = query.value.toLocaleLowerCase().trim().split(/\s+/);
    return chapters.filter(chapter => {
        const text = chapter.searchText;
        return terms.every(term => text.includes(term));
    });
});

/** Move keyboard focus to the visible chapter after navigation. */
function focusContent() {
    content.value?.focus();
}

/** Follow hash history without a server, including file:// packaged builds. */
async function navigate() {
    chapterId.value = location.hash.slice(1);
    query.value = "";
    await nextTick();
    window.scrollTo(0, 0);
    focusContent();
}

/**
 * Close search even when the result is already the current hash.
 *
 * @param id - Stable identifier of the target window, item, or request.
 */
async function openResult(id: string) {
    query.value = "";
    chapterId.value = id;
    await nextTick();
    focusContent();
}

onMounted(() => window.addEventListener("hashchange", navigate));
onUnmounted(() => window.removeEventListener("hashchange", navigate));
</script>
