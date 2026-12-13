import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect } from "vitest";
import {
    classificationPolicyPath,
    loadClassificationPolicy
} from "../../../src-electron/classification-policy";
import { validateClassificationPolicy } from "../../../src/types/classification";
import type { ImageInfo } from "../../../src/types/image";
import {
    expandClassificationLabel,
    productClassification,
    combinedProductClassification
} from "../../../src/utils/classification";

const image: ImageInfo = {
    name: "test",
    path: "/test",
    pluginId: "test",
    pluginName: "Test",
    metadata: { Classification: "DEMO" }
};

test("policy loads from administrator locations and missing files alone disable banners", async () => {
    expect(classificationPolicyPath("darwin")).toBe(
        "/Library/Application Support/Nova/classification.json"
    );
    expect(classificationPolicyPath("win32")).toBe(
        "C:\\ProgramData\\Nova\\classification.json"
    );
    expect(classificationPolicyPath("linux")).toBe(
        "/etc/nova/classification.json"
    );
    const directory = await mkdtemp(
        path.join(tmpdir(), "nova-classification-")
    );
    try {
        const file = path.join(directory, "policy.json");
        expect((await loadClassificationPolicy(file)).application).toBeNull();
        await writeFile(
            file,
            JSON.stringify({
                application: { label: "TRAINING" },
                products: { enabled: true }
            })
        );
        expect((await loadClassificationPolicy(file)).application?.label).toBe(
            "TRAINING"
        );
        await writeFile(file, "{broken");
        await expect(loadClassificationPolicy(file)).rejects.toThrow(
            /Invalid classification policy/
        );
        await writeFile(file, " ".repeat(128 * 1024 + 1));
        await expect(loadClassificationPolicy(file)).rejects.toThrow(/128 KB/);
        await mkdir(path.join(directory, "not-a-file"));
        await expect(
            loadClassificationPolicy(path.join(directory, "not-a-file"))
        ).rejects.toThrow(/Unable to read/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("policy rejects typos, non-boolean switches and CSS/HTML color fragments", () => {
    for (const value of [
        null,
        [],
        { typo: true },
        { products: null },
        { products: { styles: null } },
        { application: { label: " " } },
        { products: { enabled: "yes" } },
        { application: { label: "DEMO", background: "red;display:none" } },
        { products: { metadataKeys: [] } },
        { products: { styles: { DEMO: null } } },
        { products: { styles: { DEMO: { opacity: 0 } } } }
    ]) {
        expect(() => validateClassificationPolicy(value)).toThrow();
    }
});

test("product metadata is explicit, case-insensitive and never substitutes an assumed classification", () => {
    const policy = validateClassificationPolicy({
        application: { label: "APPLICATION" },
        products: {
            enabled: true,
            metadataKeys: ["Classification", "CollectionID.Classification"],
            styles: { DEMO: { background: "#008000", foreground: "#ffffff" } }
        }
    });
    expect(productClassification(image, policy)).toEqual({
        label: "DEMO",
        background: "#008000",
        foreground: "#ffffff"
    });
    expect(
        productClassification({ ...image, metadata: {} }, policy)
    ).toBeNull();
    expect(
        productClassification(image, validateClassificationPolicy({}))
    ).toBeNull();
    expect(
        productClassification(
            {
                ...image,
                metadata: { "collectionid.classification": "Other marking" }
            },
            policy
        )?.label
    ).toBe("Other marking");
    const nested = {
        ...image,
        metadata: { CollectionID: { Classification: "nested" } }
    } as unknown as ImageInfo;
    expect(productClassification(nested, policy)?.label).toBe("nested");
    const combined = combinedProductClassification(
        [image, { ...image, metadata: { Classification: "OTHER" } }],
        policy
    );
    expect(combined?.label).toBe("Sources: DEMO | OTHER");
    expect(combinedProductClassification([image, image], policy)?.label).toBe(
        "DEMO"
    );
});

test("short classification levels expand without losing suffixes or configured colors", () => {
    for (const [code, name] of [
        ["U", "UNCLASSIFIED"],
        ["c", "CONFIDENTIAL"],
        ["S", "SECRET"],
        ["TS", "TOP SECRET"]
    ]) {
        expect(expandClassificationLabel(code!)).toBe(name);
    }
    expect(expandClassificationLabel("TS//EXAMPLE")).toBe(
        "TOP SECRET//EXAMPLE"
    );
    expect(expandClassificationLabel("C // EXAMPLE")).toBe(
        "CONFIDENTIAL // EXAMPLE"
    );
    expect(expandClassificationLabel("S band")).toBe("S band");
    const policy = validateClassificationPolicy({
        products: {
            enabled: true,
            styles: {
                U: { background: "#008000", foreground: "#ffffff" },
                Secret: { background: "#880000", foreground: "#ffffff" }
            }
        }
    });
    expect(
        productClassification(
            { ...image, metadata: { Classification: "U" } },
            policy
        )
    ).toEqual({
        label: "UNCLASSIFIED",
        background: "#008000",
        foreground: "#ffffff"
    });
    expect(
        productClassification(
            { ...image, metadata: { Classification: "S" } },
            policy
        )?.background
    ).toBe("#880000");
    expect(
        combinedProductClassification(
            [
                { ...image, metadata: { Classification: "U" } },
                { ...image, metadata: { Classification: "UNCLASSIFIED" } }
            ],
            policy
        )?.label
    ).toBe("UNCLASSIFIED");
});

test("classification policy rejects unknown product controls and malformed banner structures", () => {
    expect(() =>
        validateClassificationPolicy({ products: { editable: true } })
    ).toThrow("Unknown products policy key");
    expect(() => validateClassificationPolicy({ application: [] })).toThrow(
        "marking must be an object"
    );
    expect(() =>
        validateClassificationPolicy({
            application: {
                label: "U",
                background: "#008000",
                foreground: "#ffffff",
                css: "position:fixed"
            }
        })
    ).toThrow("Unknown banner field");
});
