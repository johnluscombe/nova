import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
/** Check public documentation and Vue setup ordering without importing runtime code. */
import ts from "typescript";
import { canGroupDeclarations } from "./code-style.ts";

const root = path.resolve(import.meta.dirname, "..");
const failures: string[] = [];

/**
 * List owned source files while excluding installed and generated packages.
 * @param directory - Source directory to traverse.
 * @returns TypeScript and Vue source paths in deterministic order.
 */
function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        if (
            ["node_modules", "dist", "vendor", ".quasar"].includes(entry.name)
        ) {
            return [];
        }

        const file = path.join(directory, entry.name);

        return entry.isDirectory()
            ? sourceFiles(file)
            : /\.(ts|vue)$/.test(file)
              ? [file]
              : [];
    });
}

/**
 * Record a source-linked contract failure.
 * @param file - Parsed TypeScript or extracted Vue script.
 * @param node - Declaration requiring attention.
 * @param message - Readable contract violation.
 */
function report(file: ts.SourceFile, node: ts.Node, message: string): void {
    const line =
        file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    failures.push(
        path.relative(root, file.fileName) + ":" + line + " " + message
    );
}

/**
 * Require summaries and complete public function parameter documentation.
 * @param file - Parsed source whose JSDoc is being checked.
 * @param declaration - Public declaration or IPC registration statement.
 * @param fn - Optional callable represented by this declaration.
 */
function checkDocumentation(
    file: ts.SourceFile,
    declaration: ts.Node,
    fn?: ts.SignatureDeclaration
): void {
    const docs = ts.getJSDocCommentsAndTags(declaration).filter(ts.isJSDoc);
    const doc = docs.at(-1);

    if (!doc?.comment) {
        report(file, declaration, "Missing public JSDoc summary");
    }

    if (!fn) {
        return;
    }

    for (const parameter of fn.parameters) {
        if (!ts.isIdentifier(parameter.name)) {
            continue;
        }

        if (
            !doc?.tags?.some(
                tag =>
                    ts.isJSDocParameterTag(tag) &&
                    tag.name.getText(file) === parameter.name.getText(file) &&
                    tag.comment
            )
        ) {
            report(
                file,
                declaration,
                "Missing @param description for " + parameter.name.getText(file)
            );
        }
    }
}

/**
 * Validate public function/interface summaries and every Electron IPC handler.
 * @param file - Parsed owned source module.
 */
function checkPublicDeclarations(file: ts.SourceFile): void {
    /**
     * Inspect one declaration before traversing its nested declarations.
     * @param node - Current parsed TypeScript declaration or expression.
     */
    function visit(node: ts.Node): void {
        const exported =
            ts.canHaveModifiers(node) &&
            ts
                .getModifiers(node)
                ?.some(
                    modifier => modifier.kind === ts.SyntaxKind.ExportKeyword
                );

        if (ts.isInterfaceDeclaration(node)) {
            checkDocumentation(file, node);
        } else if (ts.isFunctionDeclaration(node) && exported) {
            checkDocumentation(file, node, node);
        } else if (ts.isVariableStatement(node) && exported) {
            for (const declaration of node.declarationList.declarations) {
                if (
                    declaration.initializer &&
                    (ts.isArrowFunction(declaration.initializer) ||
                        ts.isFunctionExpression(declaration.initializer))
                ) {
                    checkDocumentation(file, node, declaration.initializer);
                }
            }
        } else if (
            ts.isCallExpression(node) &&
            /\.ipc\.(?:handle|handleOnce|on|once)$/.test(
                node.expression.getText(file)
            )
        ) {
            const handler = node.arguments[1];
            checkDocumentation(
                file,
                node.parent,
                handler &&
                    (ts.isArrowFunction(handler) ||
                        ts.isFunctionExpression(handler))
                    ? handler
                    : undefined
            );
        }

        ts.forEachChild(node, visit);
    }

    visit(file);
}

/**
 * Classify Vue declarations by the required setup phases.
 * @param node - Top-level setup statement.
 * @param file - Parsed setup module.
 * @returns Ordered phase, or undefined for auxiliary constants and types.
 */
function setupPhase(
    node: ts.Statement,
    file: ts.SourceFile
): number | undefined {
    if (
        ts.isImportDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node)
    ) {
        return undefined;
    }

    if (ts.isFunctionDeclaration(node)) {
        return 5;
    }

    if (ts.isVariableStatement(node)) {
        const initializers = node.declarationList.declarations.flatMap(
            declaration =>
                declaration.initializer ? [declaration.initializer] : []
        );
        const names = initializers
            .filter(ts.isCallExpression)
            .map(call => call.expression.getText(file));

        if (
            names.some(name =>
                ["defineProps", "defineEmits", "defineModel"].includes(name)
            )
        ) {
            return 1;
        }

        if (names.includes("computed")) {
            return 3;
        }

        if (
            names.some(name =>
                [
                    "ref",
                    "shallowRef",
                    "reactive",
                    "shallowReactive",
                    "toRefs"
                ].includes(name)
            )
        ) {
            return 2;
        }

        if (
            initializers.some(
                value =>
                    ts.isArrowFunction(value) || ts.isFunctionExpression(value)
            )
        ) {
            return 5;
        }
    }

    if (
        ts.isExpressionStatement(node) &&
        ts.isCallExpression(node.expression)
    ) {
        const name = node.expression.expression.getText(file);

        if (["defineProps", "defineEmits"].includes(name)) {
            return 1;
        }

        if (/^watch(?:Effect|PostEffect|SyncEffect)?$/.test(name)) {
            return 4;
        }

        if (/^on[A-Z]/.test(name)) {
            return 6;
        }
    }

    return undefined;
}

/**
 * Check Composition API syntax, declaration phase order, and phase spacing.
 * @param file - Parsed Vue setup content.
 * @param opening - Original script element opening tag.
 */
function checkVueSetup(file: ts.SourceFile, opening: string): void {
    if (!/\bsetup\b/.test(opening) || !/lang=["']ts["']/.test(opening)) {
        failures.push(
            path.relative(root, file.fileName) +
                ": expected <script setup lang=ts>"
        );
    }

    let phase = 0;
    let previous: ts.Statement | undefined;
    let previousPhase: number | undefined;

    for (const statement of file.statements) {
        const current = setupPhase(statement, file);

        if (current !== undefined) {
            if (current < phase) {
                report(
                    file,
                    statement,
                    "Vue setup declaration is outside its required phase"
                );
            }

            phase = Math.max(phase, current);
        }

        if (
            previous &&
            ((current ?? 0) >= 3 || (previousPhase ?? 0) >= 3) &&
            !canGroupDeclarations(previous, statement, file)
        ) {
            const comments =
                ts.getLeadingCommentRanges(file.text, statement.pos) ?? [];
            const start = comments[0]?.pos ?? statement.getStart(file);

            if (!/\n[\t ]*\r?\n/.test(file.text.slice(previous.end, start))) {
                report(
                    file,
                    statement,
                    "Separate declarations with one blank line unless they form a related one-line group"
                );
            }
        }

        previous = statement;
        previousPhase = current;
    }
}

for (const directory of [
    "src",
    "src-electron",
    "scripts",
    "tests",
    "testing",
    "manual",
    "examples"
]) {
    for (const source of sourceFiles(path.join(root, directory))) {
        let text = readFileSync(source, "utf8");
        let opening: string | undefined;

        if (source.endsWith(".vue")) {
            const script = /(<script[^>]*>)([\s\S]*?)<\/script>/.exec(text);

            if (!script) {
                continue;
            }

            opening = script[1];
            text = script[2]!;
        }

        const file = ts.createSourceFile(
            source,
            text,
            ts.ScriptTarget.Latest,
            true
        );
        checkPublicDeclarations(file);

        if (opening !== undefined) {
            checkVueSetup(file, opening);
        }
    }
}

if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
} else {
    console.log("Public documentation and Vue setup contracts passed.");
}
