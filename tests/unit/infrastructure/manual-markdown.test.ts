import { expect, test } from "vitest";
import { compileChapter } from "../../../manual/markdown";

test("Markdown chapters preserve rich content and convert chapter links for offline navigation", async () => {
    const module = compileChapter(
        `# Test chapter

Find tools here.

## A task

1. Choose **Help**.

| Tool | Purpose |
| --- | --- |
| Help | Manual |

> Remember this.

\`\`\`json
{"example": true}
\`\`\`

[Settings](09-settings.md)
`,
        "01-test.md"
    );
    const { default: chapter } = await import(
        /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(module)}`
    );
    expect(chapter).toMatchObject({
        id: "test",
        title: "Test chapter",
        summary: "Find tools here."
    });
    expect(chapter.html).toContain("<strong>Help</strong>");
    expect(chapter.html).toContain("<table>");
    expect(chapter.html).toContain("<blockquote>");
    expect(chapter.html).toContain('class="language-json"');
    expect(chapter.html).toContain('href="#settings"');
    expect(chapter.html).not.toContain("<h1>");
    expect(chapter.searchText).toContain("choose **help**");
});

test("manual authoring errors fail the build with the offending filename", () => {
    for (const [source, file] of [
        ["# Title\n\nSummary.", "unnumbered.md"],
        ["## Title\n\nSummary.", "01-test.md"],
        ["# Title\n\n## Missing summary\n\nBody.", "01-test.md"]
    ]) {
        expect(() => compileChapter(source!, file!)).toThrow(file);
    }
    expect(() =>
        compileChapter(
            "# Title\n\nSummary.\n\n![Remote](https://example.com/image.png)",
            "01-test.md"
        )
    ).toThrow("relative local paths");
});
