"""Generate tiny synthetic SSC XML packages and native COSAR v1/v2 binaries.

These are numerical reader fixtures, not real acquisitions or certified products.
"""

from pathlib import Path
import struct
import numpy as np

ROOT = Path(__file__).resolve().parent
FILLER = 0x7F7F7F7F


def write_cosar(
    file: Path, version: int = 1, width: int = 32, height: int = 24, layer: int = 0
) -> None:
    """Write known I/Q values with independently testable range and azimuth masks."""
    file.parent.mkdir(parents=True, exist_ok=True)
    stride = max(48, 4 * (width + 2))
    size = stride * (height + 4)
    data = bytearray(struct.pack(">I", FILLER) * (size // 4))
    data[:48] = struct.pack(
        ">7I4sIId",
        FILLER,
        0,
        width,
        height,
        1,
        stride,
        height + 4,
        b"CSAR",
        version,
        1,
        0.0,
    )
    for line, value in ((1, 0), (2, 1), (3, height)):
        for column in range(width):
            struct.pack_into(">I", data, line * stride + 8 + column * 4, value)
    # The first range column begins on azimuth row 2. Row 1 excludes its last pixel.
    struct.pack_into(">I", data, 2 * stride + 8, 2)
    dtype = np.dtype(">i2" if version == 1 else ">f2")
    for row in range(height):
        start = (row + 4) * stride
        struct.pack_into(">2I", data, start, 1, width - 1 if row == 0 else width)
        columns = np.arange(width)
        parts = np.stack(
            (row * 100 + columns + 1 + layer * 1000, -(columns + 2)), axis=1
        )
        if version == 2:
            parts = parts + 0.5
        data[start + 8 : start + 8 + width * 4] = parts.astype(dtype).tobytes()
    file.write_bytes(data)


def write_product(
    directory: Path, version: int = 1, width: int = 32, height: int = 24
) -> Path:
    """Write an SSC main XML and two referenced polarization measurements."""
    directory.mkdir(parents=True, exist_ok=True)
    satellite = "TSX1" if version == 1 else "TDX1"
    mission = "TSX-1" if version == 1 else "TDX-1"
    name = f"{satellite}_SAR__SSC___SM_S_SRA_20240101T000000_20240101T000001.xml"
    components = []
    for layer, pol in enumerate(("HH", "HV")):
        measurement = f"image_{pol}.cos"
        write_cosar(
            directory / "IMAGEDATA" / measurement, version, width, height, layer
        )
        components.append(
            f'<imageData layerIndex="{layer + 1}"><polLayer>{pol}</polLayer><file><location><path>IMAGEDATA</path><filename>{measurement}</filename></location></file></imageData>'
        )
    source = directory / name
    source.write_text(
        f"""<?xml version="1.0" encoding="UTF-8"?>
<level1Product xmlns="urn:nova:synthetic:terrasar">
  <productComponents>{"".join(components)}</productComponents>
  <productInfo>
    <missionInfo><mission>{mission}</mission><absOrbit>0</absOrbit><orbitDirection>ASCENDING</orbitDirection></missionInfo>
    <acquisitionInfo><imagingMode>SM</imagingMode><lookDirection>RIGHT</lookDirection></acquisitionInfo>
    <productVariantInfo><productType>SSC</productType></productVariantInfo>
    <imageDataInfo><imageDataType>COMPLEX</imageDataType><imageDataFormat>COSAR</imageDataFormat><imageRaster><numberOfRows>{height}</numberOfRows><numberOfColumns>{width}</numberOfColumns><rowSpacing units="s">0.00000002</rowSpacing><columnSpacing units="s">0.0001</columnSpacing></imageRaster></imageDataInfo>
    <sceneInfo><start><timeUTC>2024-01-01T00:00:00Z</timeUTC></start><stop><timeUTC>2024-01-01T00:00:01Z</timeUTC></stop></sceneInfo>
  </productInfo>
</level1Product>""",
        encoding="utf-8",
    )
    return source


if __name__ == "__main__":
    for version in (1, 2):
        print(write_product(ROOT / f"cosar-v{version}", version))
