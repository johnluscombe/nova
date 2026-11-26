"""Generate a deterministic CRSD signal matrix for opening manually in Nova."""

import argparse
from pathlib import Path
import runpy
import sys

sys.dont_write_bytecode = True

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests/unit/python"))


def generate(output):
    """Write a complete SARkit CRSD container with synthetic chirps, pulses, and noise."""

    fixtures = runpy.run_path(
        str(ROOT / "tests/unit/python/crsd-reader.test.py"), run_name="fixture"
    )
    vector = np.linspace(-1, 1, 128)[:, None]
    sample = np.linspace(-1, 1, 256)[None, :]
    envelope = (
        0.03
        + np.exp(-(((sample - 0.45 * np.sin(3 * vector)) / 0.1) ** 2))
        + 0.6 * np.exp(-(((sample + 0.5 * vector) / 0.045) ** 2))
    )
    phase = 2 * np.pi * (12 * sample + 5 * sample**2 + 4 * vector * sample)
    noise = np.random.default_rng(42)
    signal = envelope * np.exp(1j * phase) + 0.01 * (
        noise.standard_normal(envelope.shape)
        + 1j * noise.standard_normal(envelope.shape)
    )
    output = Path(output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    fixtures["CrsdReaderTests"].fixture(output, signal.astype(np.complex64))

    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "output",
        nargs="?",
        type=Path,
        default=ROOT / "examples/data/crsd/synthetic.crsd",
    )
    args = parser.parse_args()
    print(generate(args.output))
