"""Type-check the strict worker boundary models using the current interpreter."""

from __future__ import annotations
import subprocess
import sys
from pathlib import Path


def main() -> int:
    """Run Pyright against the configured strict request-schema modules.

    Returns:
        The type checker's exit status for local and CI callers.
    """
    return subprocess.run(
        [sys.executable, "-m", "pyright", "--pythonpath", sys.executable],
        cwd=Path(__file__).resolve().parents[1],
        check=False,
    ).returncode


if __name__ == "__main__":
    raise SystemExit(main())
