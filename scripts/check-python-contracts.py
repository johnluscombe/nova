"""Check typing and parameter documentation for Nova's runtime Python functions."""

from __future__ import annotations
import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def function_errors(
    node: ast.FunctionDef | ast.AsyncFunctionDef, require_docs: bool = True
) -> list[str]:
    """Find missing annotations and parameter descriptions on one function.

    Args:
        node: Parsed runtime function or method, including nested helpers.
        require_docs: Whether this module ships as a documented runtime API.

    Returns:
        Readable contract violations; implicit self/cls parameters are excluded.
    """

    parameters = [
        arg
        for arg in (
            *node.args.posonlyargs,
            *node.args.args,
            *node.args.kwonlyargs,
        )
        if arg.arg not in ("self", "cls")
    ]

    parameters += [arg for arg in (node.args.vararg, node.args.kwarg) if arg]

    errors = []
    if node.returns is None:
        errors.append("missing return annotation")

    doc = ast.get_docstring(node) or ""
    if require_docs and not doc:
        errors.append("missing docstring")

    parameter_docs = doc.partition("Args:")[2]
    for parameter in parameters:
        if parameter.annotation is None:
            errors.append(f"missing type for {parameter.arg}")
        if require_docs and not re.search(
            rf"(?m)^\s*\*{{0,2}}{re.escape(parameter.arg)}:\s*\S",
            parameter_docs,
        ):
            errors.append(
                f"missing parameter documentation for {parameter.arg}"
            )

    return errors


def check_file(file: Path) -> list[str]:
    """Check every function in a runtime module without importing its dependencies.

    Args:
        file: Python module to parse.

    Returns:
        Diagnostics containing source path, function, and line number.
    """

    tree = ast.parse(file.read_text(encoding="utf8"), filename=str(file))
    return [
        f"{file.relative_to(ROOT)}:{node.lineno} {node.name}: {error}"
        for node in ast.walk(tree)
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        for error in function_errors(
            node,
            "src-electron" in file.relative_to(ROOT).parts
            or "scripts" in file.relative_to(ROOT).parts,
        )
    ]


def main() -> int:
    """Report runtime Python contract violations and return a CI-compatible status."""

    errors = [
        error
        for directory in (
            ROOT / "src-electron/electron-assets",
            ROOT / "scripts",
            ROOT / "tests",
            ROOT / "examples",
        )
        for file in sorted(directory.rglob("*.py"))
        for error in check_file(file)
    ]

    if errors:
        print("\n".join(errors))
        return 1

    print(
        "All owned Python functions have parameter/return types; runtime and scripts have parameter documentation."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
