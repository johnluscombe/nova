"""Generate tiny synthetic SSC XML packages and native COSAR v1/v2 binaries.

These are numerical reader fixtures, not real acquisitions or certified products.
"""

from pathlib import Path
import struct

import numpy as np

ROOT = Path(__file__).resolve().parent
FILLER = 0x7F7F7F7F
HEADER_BYTES = 48
BYTES_PER_COMPLEX_SAMPLE = 4
ANNOTATION_LINES = 4
RANGE_ANNOTATION_BYTES = 8


def write_cosar(
    file: Path,
    version: int = 1,
    width: int = 32,
    height: int = 24,
    layer: int = 0,
) -> None:
    """Write known I/Q values with independently testable range and azimuth masks."""

    file.parent.mkdir(parents=True, exist_ok=True)
    # Each line starts with two annotation words, followed by I/Q samples.
    line_bytes = max(HEADER_BYTES, BYTES_PER_COMPLEX_SAMPLE * (width + 2))
    file_bytes = line_bytes * (height + ANNOTATION_LINES)
    data = bytearray(struct.pack(">I", FILLER) * (file_bytes // 4))

    data[:HEADER_BYTES] = struct.pack(
        ">7I4sIId",
        FILLER,
        0,
        width,
        height,
        1,
        line_bytes,
        height + ANNOTATION_LINES,
        b"CSAR",
        version,
        1,
        0.0,
    )
    # ASRI, ASFV and ASLV occupy the remaining three annotation lines.
    for line, value in ((1, 0), (2, 1), (3, height)):
        for column in range(width):
            struct.pack_into(
                ">I",
                data,
                line * line_bytes + RANGE_ANNOTATION_BYTES + column * 4,
                value,
            )

    # The first range column begins on azimuth row 2. Row 1 excludes its last pixel.
    struct.pack_into(">I", data, 2 * line_bytes + RANGE_ANNOTATION_BYTES, 2)

    dtype = np.dtype(">i2" if version == 1 else ">f2")
    columns = np.arange(width)

    for row in range(height):
        line_offset = (row + ANNOTATION_LINES) * line_bytes
        last_valid_column = width - 1 if row == 0 else width
        struct.pack_into(">2I", data, line_offset, 1, last_valid_column)

        real = row * 100 + columns + 1 + layer * 1000
        imaginary = -(columns + 2)
        parts = np.stack((real, imaginary), axis=1)
        if version == 2:
            parts = parts + 0.5

        samples_offset = line_offset + RANGE_ANNOTATION_BYTES
        samples_end = samples_offset + width * BYTES_PER_COMPLEX_SAMPLE
        data[samples_offset:samples_end] = parts.astype(dtype).tobytes()

    file.write_bytes(data)


def write_product(
    directory: Path, version: int = 1, width: int = 32, height: int = 24
) -> Path:
    """Write an SSC main XML and two referenced polarization measurements."""

    directory.mkdir(parents=True, exist_ok=True)
    satellite = "TSX1" if version == 1 else "TDX1"
    mission = "TSX-1" if version == 1 else "TDX-1"
    name = (
        f"{satellite}_SAR__SSC___SM_S_SRA_20240101T000000_20240101T000001.xml"
    )

    components = []
    for layer, polarization in enumerate(("HH", "HV")):
        measurement = f"image_{polarization}.cos"
        write_cosar(
            directory / "IMAGEDATA" / measurement, version, width, height, layer
        )
        components.append(
            f'<imageData layerIndex="{layer + 1}">'
            f"<polLayer>{polarization}</polLayer>"
            "<file><location><path>IMAGEDATA</path>"
            f"<filename>{measurement}</filename>"
            "</location></file></imageData>"
        )

    mission_info = (
        f"<missionInfo><mission>{mission}</mission>"
        "<absOrbit>0</absOrbit><orbitDirection>ASCENDING</orbitDirection>"
        "</missionInfo>"
    )
    acquisition_info = (
        "<acquisitionInfo><imagingMode>SM</imagingMode>"
        "<lookDirection>RIGHT</lookDirection></acquisitionInfo>"
    )
    image_data_info = (
        "<imageDataInfo><imageDataType>COMPLEX</imageDataType>"
        "<imageDataFormat>COSAR</imageDataFormat><imageRaster>"
        f"<numberOfRows>{height}</numberOfRows>"
        f"<numberOfColumns>{width}</numberOfColumns>"
        '<rowSpacing units="s">0.00000002</rowSpacing>'
        '<columnSpacing units="s">0.0001</columnSpacing>'
        "</imageRaster></imageDataInfo>"
    )
    scene_info = (
        "<sceneInfo><start><timeUTC>2024-01-01T00:00:00Z</timeUTC></start>"
        "<stop><timeUTC>2024-01-01T00:00:01Z</timeUTC></stop></sceneInfo>"
    )

    source = directory / name
    source.write_text(
        f"""<?xml version="1.0" encoding="UTF-8"?>
<level1Product xmlns="urn:nova:synthetic:terrasar">
  <productComponents>{"".join(components)}</productComponents>
  <productInfo>
    {mission_info}
    {acquisition_info}
    <productVariantInfo><productType>SSC</productType></productVariantInfo>
    {image_data_info}
    {scene_info}
  </productInfo>
</level1Product>""",
        encoding="utf-8",
    )

    return source


if __name__ == "__main__":
    for version in (1, 2):
        print(write_product(ROOT / f"cosar-v{version}", version))
