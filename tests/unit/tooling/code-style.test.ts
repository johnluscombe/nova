import ts from "typescript";
import { expect, test } from "vitest";
import { canGroupDeclarations } from "../../../scripts/code-style";

for (const [name, code] of [
    ["variables", "const x = ref(0);\nconst y = ref(0);"],
    [
        "computed values",
        "const x = computed(() => 1);\nconst y = computed(() => 2);"
    ],
    ["watchers", "watch(x, update);\nwatch(y, update);"],
    ["lifecycle hooks", "onMounted(start);\nonBeforeUnmount(stop);"]
]) {
    test(`related one-line ${name} may share a compact group`, () => {
        const file = ts.createSourceFile(
            "example.ts",
            code!,
            ts.ScriptTarget.Latest,
            true
        );
        expect(
            canGroupDeclarations(file.statements[0]!, file.statements[1]!, file)
        ).toBe(true);
    });
}

for (const [name, code] of [
    [
        "multiline computed values",
        "const x = computed(\n () => 1\n);\nconst y = computed(() => 2);"
    ],
    ["function declarations", "function x() {}\nfunction y() {}"],
    ["function-valued variables", "const x = () => 1;\nconst y = () => 2;"],
    [
        "different declaration categories",
        "const x = ref(0);\nconst y = computed(() => x.value);"
    ],
    [
        "documented declarations",
        "const x = ref(0);\n/** Separate responsibility. */\nconst y = ref(0);"
    ]
]) {
    test(`${name} keep a separator`, () => {
        const file = ts.createSourceFile(
            "example.ts",
            code!,
            ts.ScriptTarget.Latest,
            true
        );
        expect(
            canGroupDeclarations(file.statements[0]!, file.statements[1]!, file)
        ).toBe(false);
    });
}
