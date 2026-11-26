"""Create tiny, explicitly synthetic JAXA CEOS Level 1.1/1.5 layout examples.

These exercise native binary records and companion filenames, not real radar
acquisitions, calibration, orbit reconstruction, or geolocation accuracy.
"""

from pathlib import Path
import struct

import numpy as np

ROOT = Path(__file__).resolve().parent
IMAGE_DESCRIPTOR_BYTES = 720
LEADER_DESCRIPTOR_BYTES = 720
DATASET_SUMMARY_BYTES = 4096
VOLUME_DESCRIPTOR_BYTES = 360


def record(
    number: int, kind: tuple[int, int, int, int], size: int
) -> bytearray:
    """Create an ASCII-padded CEOS record with a big-endian binary header."""

    data = bytearray(b" " * size)
    data[:12] = struct.pack(">I4BI", number, *kind, size)
    return data


def field(data: bytearray, offset: int, size: int, value: object) -> None:
    """Populate a one-based, fixed-width ASCII field."""

    encoded_value = str(value).encode("ascii")
    if len(encoded_value) > size:
        raise ValueError("Synthetic CEOS field overflow")
    data[offset - 1 : offset - 1 + size] = encoded_value.ljust(size)


def write_product(
    directory: Path,
    mission: str = "ALOS2",
    level: str = "1.1",
    width: int = 32,
    height: int = 24,
) -> Path:
    """Write a leader, volume and HH/HV image pair with exact predictable samples."""

    directory.mkdir(parents=True, exist_ok=True)
    product = (
        f"ALOS2000000000-240101-UBSL{level}__A"
        if mission == "ALOS2"
        else f"ALPSR000000000-P{level}__A"
    )

    # The leader identifies the mission and supplies collection/spacing metadata.
    leader = record(1, (11, 192, 18, 18), LEADER_DESCRIPTOR_BYTES)
    summary = record(2, (18, 10, 18, 20), DATASET_SUMMARY_BYTES)
    for offset, size, value in (
        (21, 32, "SYNTHETIC NOVA TEST DATA"),
        (69, 32, "20240101000000000"),
        (165, 16, "GRS80"),
        (397, 16, mission),
        (413, 32, f"{mission} -L"),
        (445, 8, 0),
        (1687, 16, 4.5),
        (1703, 16, 8.5),
    ):
        field(summary, offset, size, value)

    entry = directory / f"LED-{product}"
    entry.write_bytes(leader + summary)

    volume = record(1, (192, 192, 18, 18), VOLUME_DESCRIPTOR_BYTES)
    field(volume, 61, 16, "SYNTHETIC NOVA")
    (directory / f"VOL-{product}").write_bytes(volume)

    complex_source = level == "1.1"
    if complex_source:
        prefix_bytes = 544 if mission == "ALOS2" else 412
    else:
        prefix_bytes = 192
    dtype = np.dtype(">c8" if complex_source else ">u2")
    line_size = prefix_bytes + width * dtype.itemsize
    columns = np.arange(width)

    # Each polarization has its own image descriptor and fixed-length lines.
    for layer, polarization in enumerate(("HH", "HV")):
        descriptor = record(1, (50, 192, 18, 18), IMAGE_DESCRIPTOR_BYTES)
        fields = (
            (13, 2, "A "),
            (17, 12, "CEOS-SAR"),
            (181, 6, height),
            (187, 6, line_size),
            (217, 4, 32 if complex_source else 16),
            (221, 4, 2 if complex_source else 1),
            (225, 4, dtype.itemsize),
            (233, 4, 1),
            (237, 8, height),
            (245, 4, 0),
            (249, 8, width),
            (257, 4, 0),
            (261, 4, 0),
            (265, 4, 0),
            (269, 4, "BSQ"),
            (273, 2, 1),
            (277, 4, prefix_bytes),
            (281, 8, width * dtype.itemsize),
            (289, 4, 0),
            (429, 4, "C*8" if complex_source else "IU2"),
        )
        for offset, size, value in fields:
            field(descriptor, offset, size, value)

        with (directory / f"IMG-{polarization}-{product}").open("wb") as output:
            output.write(descriptor)
            for row in range(height):
                line = record(
                    row + 2,
                    (50, 10 if complex_source else 11, 18, 20),
                    line_size,
                )
                real = row * 100 + columns + 1 + layer * 10000
                values = real + 1j * (columns + 2) if complex_source else real
                line[prefix_bytes:] = values.astype(dtype).tobytes()
                output.write(line)

    return entry


if __name__ == "__main__":
    for mission in ("ALOS", "ALOS2"):
        for level in ("1.1", "1.5"):
            print(
                write_product(
                    ROOT / f"{mission.lower()}-l{level}", mission, level
                )
            )
