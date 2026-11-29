"""Generate matching synthetic multi-channel and gzip-compressed CPHD examples."""

from pathlib import Path
import runpy
import sys

import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
OUTPUT = Path(__file__).resolve().parent


def channel_samples(rows: int, columns: int, phase_offset: float) -> np.ndarray:
    """Build deterministic complex fringes with two bright synthetic returns.

    Args:
        rows: Number of phase-history vectors.
        columns: Number of samples per vector.
        phase_offset: Channel-specific phase offset in radians.
    """
    row, column = np.mgrid[:rows, :columns]
    y, x = row / rows, column / columns
    amplitude = (
        1
        + 20 * np.exp(-((x - 0.3) ** 2 + (y - 0.4) ** 2) / 0.006)
        + 12 * np.exp(-((x - 0.7) ** 2 + (y - 0.65) ** 2) / 0.012)
    )
    phase = 2 * np.pi * (3 * x + 2 * y + 4 * x * y) + phase_offset
    return (amplitude * np.exp(1j * phase)).astype(np.complex64)


def main() -> None:
    """Reuse the tested CPHD writer fixtures for identical decoded source arrays."""
    fixtures = runpy.run_path(
        str(ROOT / "tests/unit/python/cphd-reader.test.py")
    )
    writer = fixtures["CphdReaderTests"]
    signals = [channel_samples(96, 128, 0), channel_samples(64, 160, 0.75)]
    # Keep the version samples numerically comparable; legacy 0.3 has one channel.
    for version in ("0.3.0", "1.0.0", "1.0.1", "1.1.0"):
        output = OUTPUT / f"synthetic-v{version}.cphd"
        if version == "0.3.0":
            writer.legacy_fixture(output, signals[0])
        else:
            writer.fixture(output, signals, version=version)
        print(f"{output.relative_to(ROOT)} ({output.stat().st_size:,} bytes)")

    for domain in ("FX", "TOA"):
        for collect_type in ("MONOSTATIC", "BISTATIC"):
            output = (
                OUTPUT
                / f"synthetic-{domain.lower()}-{collect_type.lower()}.cphd"
            )
            writer.fixture(
                output, signals, domain=domain, collect_type=collect_type
            )
            print(
                f"{output.relative_to(ROOT)} ({output.stat().st_size:,} bytes)"
            )

    for name, compressed in (
        ("synthetic-multichannel.cphd", False),
        ("synthetic-compressed.cphd", True),
    ):
        output = OUTPUT / name
        if compressed:
            writer.compressed_fixture(output, signals, codec="GZIP")
        else:
            writer.fixture(output, signals)
        print(f"{output.relative_to(ROOT)} ({output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
