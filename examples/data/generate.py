"""Regenerate every bundled synthetic example using the Scientific Imagery environment."""

from pathlib import Path
import subprocess
import sys


def main():
    """Run each format generator in an isolated process, stopping on failure."""

    root = Path(__file__).resolve().parent
    generators = [
        root / "generate-products.py",
        root / "generate-variations.py",
        root.parents[1] / "scripts/generate-crsd-sample.py",
        *sorted(root.glob("*/generate-*.py")),
    ]

    for generator in generators:
        print(f"Running {generator.relative_to(root.parents[1])}", flush=True)
        subprocess.run([sys.executable, str(generator)], check=True)


if __name__ == "__main__":
    main()
