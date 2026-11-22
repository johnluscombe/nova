/** A Markdown chapter compiled by Vite, including text for local search. */
export interface ManualChapter {
    id: string;

    title: string;

    summary: string;

    html: string;

    searchText: string;
}

const modules = import.meta.glob<ManualChapter>("./chapters/*.md", {
    eager: true,
    import: "default"
});

export const chapters = Object.entries(modules)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, chapter]) => chapter);
