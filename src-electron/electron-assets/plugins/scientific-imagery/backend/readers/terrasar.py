"""TerraSAR-X/TanDEM-X complex and detected product discovery and XML validation."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from typing import TYPE_CHECKING, Final

from enums import ReaderType
from lxml import etree

from .cosar import CosarSamples
from .xml_sources import read_xml, referenced_file

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        JsonObject,
        Metadata,
        PathInput,
        ScientificMetadata,
        Reader,
    )


COSAR_EXTENSIONS: Final = (".cos", ".cosar")
MAX_LAYERS: Final = 4096
METADATA_FIELDS: Final = {
    "Mission": "productInfo/missionInfo/mission",
    "Orbit": "productInfo/missionInfo/absOrbit",
    "Orbit direction": "productInfo/missionInfo/orbitDirection",
    "Acquisition mode": "productInfo/acquisitionInfo/imagingMode",
    "Look direction": "productInfo/acquisitionInfo/lookDirection",
    "Acquisition start": "productInfo/sceneInfo/start/timeUTC",
    "Acquisition stop": "productInfo/sceneInfo/stop/timeUTC",
    "Range sample spacing": "productInfo/imageDataInfo/imageRaster/rowSpacing",
    "Azimuth sample spacing": "productInfo/imageDataInfo/imageRaster/columnSpacing",
}


def is_terrasar_path(file_path: PathInput) -> bool:
    """Recognize native product XML entry names or a COSAR binary extension.

    Args:
        file_path: Local input selected by the user.
    """

    path = Path(file_path)
    return path.suffix.lower() in COSAR_EXTENSIONS or (
        path.suffix.lower() == ".xml"
        and path.name.upper().startswith(
            tuple(
                f"{mission}_SAR__{kind}"
                for mission in ("TSX1", "TDX1")
                for kind in ("SSC", "MGD", "GEC", "EEC")
            )
        )
    )


def value(root: etree._Element, path: str) -> str:
    """Read a direct XML path independent of namespace prefixes.

    Args:
        root: Product or component XML element.
        path: Slash-separated direct child element names.
    """

    query = _element_path(path)

    return str(root.xpath(f"string({query})")).strip()


def _element_path(path: str) -> str:
    """Build a namespace-independent XPath for a direct child path.

    Args:
        path: Slash-separated direct child element names.
    """

    return "/".join(f"*[local-name()='{part}']" for part in path.split("/"))


def _measurement_layer(
    component: etree._Element,
    product_directory: Path,
    layer_index: int,
    detected: bool = False,
) -> tuple[str, Path]:
    """Resolve one named polarization/beam measurement within its local product.

    Args:
        component: Image component from the product XML.
        product_directory: Parent directory of the main product XML.
        layer_index: One-based measurement position in the product selector.
        detected: Whether the measurement must be a detected GeoTIFF.
    """

    polarization = value(component, "polLayer")
    if polarization not in ("HH", "HV", "VH", "VV"):
        raise ValueError("Unsupported TerraSAR-X SSC polarization")

    filename = value(component, "file/location/filename")
    directory = value(component, "file/location/path")
    if (
        not filename
        or Path(filename).name != filename
        or "/" in filename
        or "\\" in filename
    ):
        raise ValueError("Invalid TerraSAR-X measurement filename")

    relative_path = f"{directory}/{filename}" if directory else filename
    measurement = referenced_file(
        product_directory.resolve(), relative_path, format_name="TerraSAR-X"
    )
    if (
        measurement.suffix.lower()
        not in ((".tif", ".tiff") if detected else COSAR_EXTENSIONS)
        or not measurement.is_file()
    ):
        raise ValueError("Missing TerraSAR-X companion measurement")

    beam = value(component, "beamID")
    label = f"{polarization} / {beam}" if beam else polarization

    return f"{label} ({layer_index})", measurement


def _product_metadata(root: etree._Element) -> Metadata:
    """Collect product annotations with their supplied units intact.

    Args:
        root: Validated SSC product XML root.
    """

    info = {}

    for label, path in METADATA_FIELDS.items():
        content = value(root, path)
        if content:
            nodes = root.xpath(_element_path(path))
            unit = nodes[0].get("units", "") if nodes else ""
            info[label] = f"{content} {unit}".strip()

    return info


def product_layers(
    file: Path,
    product_type: str = "SSC",
) -> tuple[Metadata, list[tuple[str, Path]], tuple[int, int]]:
    """Validate product identity and resolve bounded local image component references.

    Args:
        file: Main TSX1/TDX1 product XML, not an ancillary XML file.
        product_type: Expected product variant, SSC, MGD, GEC or EEC.
    """

    tree = read_xml(file, format_name="TerraSAR-X")
    root = tree.getroot()
    mission = value(root, "productInfo/missionInfo/mission")

    if etree.QName(
        root
    ).localname != "level1Product" or mission.upper() not in (
        "TSX-1",
        "TDX-1",
        "TERRASAR-X",
        "TANDEM-X",
    ):
        raise ValueError(
            "Expected a TerraSAR-X or TanDEM-X Level 1 SSC product XML"
        )
    if (
        product_type not in ("SSC", "MGD", "GEC", "EEC")
        or value(root, "productInfo/productVariantInfo/productType")
        != product_type
        or value(root, "productInfo/imageDataInfo/imageDataType")
        != ("COMPLEX" if product_type == "SSC" else "DETECTED")
        or value(root, "productInfo/imageDataInfo/imageDataFormat").upper()
        != ("COSAR" if product_type == "SSC" else "GEOTIFF")
    ):
        raise ValueError(
            "TerraSAR-X requires SSC COSAR or MGD/GEC/EEC GeoTIFF measurements"
        )

    components = root.xpath(
        "*[local-name()='productComponents']/*[local-name()='imageData']"
    )
    if not 1 <= len(components) <= MAX_LAYERS:
        raise ValueError("Invalid TerraSAR-X image component count")
    layers = []

    for component in components:
        layer = _measurement_layer(
            component, file.parent, len(layers) + 1, product_type != "SSC"
        )
        layers.append(layer)

    info = _product_metadata(root)
    info["Product type"] = product_type
    raster = "productInfo/imageDataInfo/imageRaster/"
    shape = (
        int(value(root, raster + "numberOfRows")),
        int(value(root, raster + "numberOfColumns")),
    )

    if min(shape) <= 0:
        raise ValueError("Invalid TerraSAR-X raster dimensions")

    return info, layers, shape


class TerraSarReader(CosarSamples):
    """Expose one SSC polarization/beam with stored orientation and complex scaling."""

    reader_type = ReaderType.TERRASAR

    def __init__(
        self, file_path: PathInput, band: int, max_pixels: int
    ) -> None:
        """Open product-referenced COSAR data or one standalone measurement.

        Args:
            file_path: Native SSC product XML or standalone COSAR binary.
            band: One-based product measurement selector.
            max_pixels: Maximum source pixels; zero disables the limit.
        """

        entry = Path(file_path)
        self.info = {}
        declared_shape = None

        if entry.suffix.lower() == ".xml":
            self.info, self.layers, declared_shape = product_layers(entry)
        else:
            self.layers = [(entry.name, entry)]

        if type(band) is not int or not 1 <= band <= len(self.layers):
            raise ValueError(
                "TerraSAR-X SSC layer is outside the available range"
            )

        self.selected = band
        label, measurement = self.layers[band - 1]
        super().__init__(measurement, max_pixels)

        if declared_shape is not None and declared_shape != (
            self.height,
            self.width,
        ):
            self.close()
            raise ValueError(
                "TerraSAR-X XML dimensions do not match COSAR source samples"
            )

        self.label = label

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return original azimuth-row and slant-range-column dimensions."""

        return ((self.height, self.width),)

    def output_info(self) -> JsonObject:
        """Expose named product layers while disabling native-product cropping."""

        return {
            "supportsCrop": False,
            "rasterBand": self.selected,
            "rasterBandCount": len(self.layers),
            "rasterBandNames": [label for label, _ in self.layers],
        }

    def metadata(self) -> Metadata:
        """Describe uncalibrated complex DN and validity-aware source interpretation."""

        format_name = (
            "TerraSAR-X SSC" if self.info else "TerraSAR-X COSAR (unannotated)"
        )
        pixel_type = (
            "Signed int16 I/Q" if self.version == 1 else "IEEE float16 I/Q"
        )

        return {
            **self.info,
            "Format": format_name,
            "Measurement": self.label,
            "COSAR version": self.version,
            "Pixel type": pixel_type,
            "Values": "Stored complex DN; scaling rate and calibration factors are not applied",
            "COSAR scaling rate": str(self.scaling_rate),
            "Calibration": "Not applied; no RCS, sigma-zero, beta-zero or gamma-zero conversion",
            "Validity": "COSAR range and azimuth validity annotations; invalid samples excluded",
            "Orientation": "Stored azimuth rows and slant-range columns; no transpose, reversal or deskew",
            "Coordinate notice": "Source pixel indices; XML time spacing is retained without inferring map coordinates or along-track distances",
        }

    def axes(self) -> ImageAxes | None:
        """Keep source pixel axes without a full SSC time/geometry transformation."""

        return None


def complex_metadata(reader: TerraSarReader) -> ScientificMetadata:
    """Adapt dimensions without inventing SICD geometry or radiometric calibration.

    Args:
        reader: Opened SSC/COSAR reader owned by its caller.
    """

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=reader.height, NumCols=reader.width),
        terrasar=reader,
    )


def open_terrasar(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Select the complex or detected adapter from validated product identity.

    Args:
        file_path: Main product XML or standalone COSAR measurement.
        band: One-based polarization/beam selection.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    entry = Path(file_path)
    if entry.suffix.lower() == ".xml":
        root = read_xml(entry, format_name="TerraSAR-X").getroot()
        kind = value(root, "productInfo/productVariantInfo/productType")
        if kind != "SSC":
            from .terrasar_detected import TerraSarDetectedReader

            return TerraSarDetectedReader(entry, band, max_pixels, kind)

    return TerraSarReader(entry, band, max_pixels)
