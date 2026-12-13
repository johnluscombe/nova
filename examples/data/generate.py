"""Regenerate the generated variation and family examples using the Scientific Imagery environment."""

import subprocess
import sys
from pathlib import Path


def main() -> None:
    """Run each format generator in an isolated process, stopping on failure."""

    root = Path(__file__).resolve().parent
    generators = [
        *sorted(root.glob("*/generate-*.py")),
    ]

    for generator in generators:
        print(f"Running {generator.relative_to(root.parents[1])}", flush=True)
        subprocess.run([sys.executable, str(generator)], check=True)


if __name__ == "__main__":
    main()
