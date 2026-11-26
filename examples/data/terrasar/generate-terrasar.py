"""Generate tiny synthetic SSC XML packages and native COSAR v1/v2 binaries.

These are numerical reader fixtures, not real acquisitions or certified products.
"""

from pathlib import Path
import struct

import numpy as np
from lxml import etree
from lxml.builder import ElementMaker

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


class ProductXml:
    """Build the synthetic SSC product tree with namespace-aware lxml elements."""

    def __init__(self, mission: str) -> None:
        """Configure the mission annotation and synthetic product namespace.

        Args:
            mission: Mission identifier, TSX-1 or TDX-1.
        """

        self.mission = mission
        namespace = "urn:nova:synthetic:terrasar"
        self.elements = ElementMaker(
            namespace=namespace, nsmap={None: namespace}
        )

    def product_components(
        self, measurements: list[tuple[str, str]]
    ) -> etree._Element:
        """Reference the ordered polarization measurements in IMAGEDATA.

        Args:
            measurements: Polarization and COSAR filename pairs in layer order.
        """

        element = self.elements
        return element.productComponents(
            *(
                element.imageData(
                    element.polLayer(polarization),
                    element.file(
                        element.location(
                            element.path("IMAGEDATA"),
                            element.filename(filename),
                        ),
                    ),
                    layerIndex=str(layer_index),
                )
                for layer_index, (polarization, filename) in enumerate(
                    measurements, 1
                )
            )
        )

    def mission_info(self) -> etree._Element:
        """Describe the synthetic mission and orbit."""

        element = self.elements
        return element.missionInfo(
            element.mission(self.mission),
            element.absOrbit("0"),
            element.orbitDirection("ASCENDING"),
        )

    def acquisition_info(self) -> etree._Element:
        """Describe the Stripmap acquisition and look direction."""

        element = self.elements
        return element.acquisitionInfo(
            element.imagingMode("SM"),
            element.lookDirection("RIGHT"),
        )

    def image_data_info(self, width: int, height: int) -> etree._Element:
        """Describe COSAR dimensions and sample spacing with explicit units.

        Args:
            width: Number of source slant-range columns.
            height: Number of source azimuth rows.
        """

        element = self.elements
        return element.imageDataInfo(
            element.imageDataType("COMPLEX"),
            element.imageDataFormat("COSAR"),
            element.imageRaster(
                element.numberOfRows(str(height)),
                element.numberOfColumns(str(width)),
                element.rowSpacing("0.00000002", units="s"),
                element.columnSpacing("0.0001", units="s"),
            ),
        )

    def scene_info(self) -> etree._Element:
        """Describe the synthetic scene's acquisition time interval."""

        element = self.elements
        return element.sceneInfo(
            element.start(element.timeUTC("2024-01-01T00:00:00Z")),
            element.stop(element.timeUTC("2024-01-01T00:00:01Z")),
        )

    def write(
        self,
        destination: Path,
        measurements: list[tuple[str, str]],
        width: int,
        height: int,
    ) -> None:
        """Serialize the complete SSC product with readable indentation.

        Args:
            destination: Native SSC product XML destination.
            measurements: Polarization and COSAR filename pairs in layer order.
            width: Number of source slant-range columns.
            height: Number of source azimuth rows.
        """

        element = self.elements
        root = element.level1Product(
            self.product_components(measurements),
            element.productInfo(
                self.mission_info(),
                self.acquisition_info(),
                element.productVariantInfo(element.productType("SSC")),
                self.image_data_info(width, height),
                self.scene_info(),
            ),
        )
        etree.ElementTree(root).write(
            str(destination),
            encoding="UTF-8",
            xml_declaration=True,
            pretty_print=True,
        )


def write_product(
    directory: Path, version: int = 1, width: int = 32, height: int = 24
) -> Path:
    """Write an SSC main XML and two referenced polarization measurements.

    Args:
        directory: Destination product directory, created if needed.
        version: COSAR encoding version; version 1 uses TSX and version 2 uses TDX.
        width: Number of source columns in each measurement.
        height: Number of source rows in each measurement.
    """

    directory.mkdir(parents=True, exist_ok=True)
    satellite = "TSX1" if version == 1 else "TDX1"
    mission = "TSX-1" if version == 1 else "TDX-1"
    name = (
        f"{satellite}_SAR__SSC___SM_S_SRA_20240101T000000_20240101T000001.xml"
    )

    measurements = []
    for layer, polarization in enumerate(("HH", "HV")):
        filename = f"image_{polarization}.cos"
        write_cosar(
            directory / "IMAGEDATA" / filename, version, width, height, layer
        )
        measurements.append((polarization, filename))

    source = directory / name
    ProductXml(mission).write(source, measurements, width, height)

    return source


def write_detected_product(
    directory: Path, product_type: str, width: int = 32, height: int = 24
) -> Path:
    """Create a synthetic detected package with two known polarization rasters."""

    import rasterio
    from rasterio.transform import from_origin

    if product_type not in ("MGD", "GEC", "EEC"):
        raise ValueError("Expected MGD, GEC or EEC")
    directory.mkdir(parents=True, exist_ok=True)
    measurements = []
    for layer, polarization in enumerate(("HH", "HV")):
        filename = f"image_{polarization}.tif"
        target = directory / "IMAGEDATA" / filename
        target.parent.mkdir(exist_ok=True)
        values = (
            np.arange(width * height).reshape(height, width) + 1 + layer * 1000
        ).astype("uint16")
        values[0, 0] = 0
        coordinates = (
            {}
            if product_type == "MGD"
            else {
                "crs": "EPSG:32632",
                "transform": from_origin(500000, 6000000, 2, 3),
            }
        )
        with rasterio.open(
            target,
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=1,
            dtype="uint16",
            nodata=0,
            **coordinates,
        ) as dataset:
            dataset.write(values, 1)
        measurements.append((polarization, filename))

    source = (
        directory
        / f"TSX1_SAR__{product_type}___SM_S_SRA_20240101T000000_20240101T000001.xml"
    )
    builder = ProductXml("TSX-1")
    builder.write(source, measurements, width, height)
    tree = etree.parse(str(source))
    replacements = {
        "productType": product_type,
        "imageDataType": "DETECTED",
        "imageDataFormat": "GEOTIFF",
    }
    for node in tree.getroot().iter():
        name = etree.QName(node).localname
        if name in replacements:
            node.text = replacements[name]
        if name in ("rowSpacing", "columnSpacing"):
            node.text = "2" if name == "rowSpacing" else "3"
            node.set("units", "m")
    tree.write(
        str(source), encoding="UTF-8", xml_declaration=True, pretty_print=True
    )
    return source


if __name__ == "__main__":
    for version in (1, 2):
        print(write_product(ROOT / f"cosar-v{version}", version))
    for kind in ("MGD", "GEC", "EEC"):
        print(write_detected_product(ROOT / kind.lower(), kind))
