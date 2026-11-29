// @vitest-environment jsdom
import { expect, test } from "vitest";
import {
    formatMetadataXml,
    metadataDocuments
} from "../../../src/utils/raw-metadata";

test("XML formatting indents nested elements while preserving mixed and whitespace-sensitive content", () => {
    const result = formatMetadataXml(
        '<root><child><value>2</value></child><text>Hello <b>world</b> !</text><keep xml:space="preserve">  <a/> </keep></root>'
    );
    expect(result).toContain("\n  <child>\n    <value>2</value>\n  </child>");
    expect(result).toContain("Hello <b>world</b> !");
    expect(result).toContain('<keep xml:space="preserve">  <a/> </keep>');
    expect(formatMetadataXml("<broken")).toBe("<broken");
    const namespaced = formatMetadataXml(
        '<root xmlns="urn:test"><a><b>1</b></a></root>'
    );
    expect(namespaced.match(/xmlns=/g)).toHaveLength(1);
    expect(namespaced).toContain("\n  <a>\n    <b>1</b>");
    expect(
        formatMetadataXml("<text><![CDATA[hello]]><b>world</b></text>")
    ).toBe("<text><![CDATA[hello]]><b>world</b></text>");
});

test("JSON metadata exposes escaped XML as separate readable documents without modifying the source", () => {
    const source = JSON.stringify({
        headers: { count: 2 },
        extensions: ["<root><a>1</a></root>"]
    });
    const documents = metadataDocuments("json", source);
    expect(documents).toHaveLength(2);
    expect(documents[0]!.content).toContain('"headers": {\n    "count": 2');
    expect(documents[1]).toEqual({
        title: "extensions[0]",
        content: "<root>\n  <a>1</a>\n</root>"
    });
    expect(JSON.parse(source).extensions[0]).toBe("<root><a>1</a></root>");
    expect(metadataDocuments("text", "plain\nannotation")[0]!.content).toBe(
        "plain\nannotation"
    );
});
