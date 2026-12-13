import ts from "typescript";

/**
 * Classify short declarations that can form a related readability group.
 * @param statement - Parsed variable declaration, watcher, or lifecycle hook.
 * @param file - Source file used to resolve the initializer or callee text.
 * @returns Group category, or undefined for functions and other statements.
 */
function declarationGroup(
    statement: ts.Statement,
    file: ts.SourceFile
): string | undefined {
    if (ts.isVariableStatement(statement)) {
        const initializers = statement.declarationList.declarations.flatMap(
            declaration =>
                declaration.initializer ? [declaration.initializer] : []
        );

        if (
            initializers.some(
                value =>
                    ts.isArrowFunction(value) || ts.isFunctionExpression(value)
            )
        ) {
            return undefined;
        }

        const calls = initializers
            .filter(ts.isCallExpression)
            .map(call => call.expression.getText(file));

        if (
            calls.some(name =>
                ["defineProps", "defineEmits", "defineModel"].includes(name)
            )
        ) {
            return undefined;
        }

        return calls.includes("computed") ? "computed" : "variable";
    }

    if (
        ts.isExpressionStatement(statement) &&
        ts.isCallExpression(statement.expression)
    ) {
        const name = statement.expression.expression.getText(file);

        if (/^watch(?:Effect|PostEffect|SyncEffect)?$/.test(name)) {
            return "watcher";
        }

        if (/^on[A-Z]/.test(name)) {
            return "lifecycle";
        }
    }

    return undefined;
}

/**
 * Allow adjacent one-line declarations without requiring a separator.
 * Relatedness remains an editorial choice; the checker only recognizes which
 * statement shapes qualify for the exception in AGENTS.md.
 * @param previous - Declaration immediately before the current statement.
 * @param current - Declaration whose leading spacing is being checked.
 * @param file - Parsed source containing both statements.
 * @returns Whether both declarations can belong to the same compact group.
 */
export function canGroupDeclarations(
    previous: ts.Statement,
    current: ts.Statement,
    file: ts.SourceFile
): boolean {
    const group = declarationGroup(previous, file);

    if (!group || group !== declarationGroup(current, file)) {
        return false;
    }

    for (const statement of [previous, current]) {
        const start = file.getLineAndCharacterOfPosition(
            statement.getStart(file)
        ).line;
        const end = file.getLineAndCharacterOfPosition(statement.end).line;

        if (start !== end) {
            return false;
        }
    }

    // Keep explanations attached to their own declaration instead of pulling
    // that declaration into the preceding compact group.
    return !ts.getLeadingCommentRanges(file.text, current.pos)?.length;
}
