"""Native RADARSAT-2 and RCM single-beam SLC products through GDAL."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Final

from enums import ReaderType
from lxml import etree

from .xml_sources import value
from .xml_sources import read_xml, referenced_file

if TYPE_CHECKING:
    from contracts import ImageAxes, JsonObject, Metadata, PathInput, Samples


POLARIZATIONS: Final = ("HH", "HV", "VH", "VV", "RH", "RV")
MAX_MEASUREMENTS: Final = 4096
OPTIONAL_XML_REFERENCES: Final = (
    "lookupTable",
    "lookupTableFileName",
    "noiseLevelFileName",
    "incidenceAngleFileName",
)


def is_radarsat_path(file_path: PathInput) -> bool:
    """Recognize the native entry filename; its contents determine the mission.

    Args:
        file_path: Local product entry path.
    """

    return Path(file_path).name.lower() == "product.xml"


def probe_product(file_path: PathInput) -> bool:
    """Identify the XML mission without loading imagery or calibration files.

    Args:
        file_path: Local product.xml file to inspect.
    """

    root = read_xml(Path(file_path), format_name="RADARSAT").getroot()
    namespace = etree.QName(root).namespace or ""
    return etree.QName(root).localname == "product" and any(
        token in namespace for token in ("/rs2", "/rcm")
    )


def _product_layout(
    root: etree._Element,
) -> tuple[str, str, str, tuple[int, int]]:
    """Identify the mission's XML layout and original raster dimensions.

    Args:
        root: Parsed product XML root.

    Returns:
        GDAL driver, display family, measurement element path, and row/column shape.
    """

    namespace = etree.QName(root).namespace or ""
    if etree.QName(root).localname != "product":
        raise ValueError("Expected a RADARSAT-2 or RCM product.xml")

    if "/rs2" in namespace:
        driver, family = "RS2", "RADARSAT-2"
        measurement_path = "imageAttributes/fullResolutionImageData"
        raster = "imageAttributes/rasterAttributes/"
        shape = (
            int(value(root, raster + "numberofLines")),
            int(value(root, raster + "numberOfSamplesPerLine")),
        )
    elif "/rcm" in namespace:
        driver, family = "RCM", "RCM"
        attributes = "sceneAttributes/imageAttributes/"
        measurement_path = attributes + "ipdf"
        shape = (
            int(value(root, attributes + "numLines")),
            int(value(root, attributes + "samplesPerLine")),
        )
        if value(root, "sceneAttributes/numberOfEntries") != "1":
            raise ValueError("RCM support requires a single-beam SLC product")
    else:
        raise ValueError("product.xml is not a RADARSAT-2 or RCM product")

    return driver, family, measurement_path, shape


def _validate_optional_xml(
    root: etree._Element,
    product_root: Path,
    relative_parent: Path,
    driver: str,
    family: str,
) -> None:
    """Validate optional XML companions that GDAL may inspect during an open.

    Args:
        root: Parsed product XML root.
        product_root: Complete product boundary used for local reference validation.
        relative_parent: Main XML directory relative to that product boundary.
        driver: Mission-specific GDAL driver identifier.
        family: Product family name used in diagnostics.
    """

    # Even uncalibrated GDAL opens can inspect these optional XML companions.
    for element in root.iter():
        tag = (
            etree.QName(element).localname
            if isinstance(element.tag, str)
            else ""
        )
        if tag not in OPTIONAL_XML_REFERENCES:
            continue
        name = (element.text or "").strip()
        if not name:
            continue
        companion_directory = (
            relative_parent / "calibration"
            if driver == "RCM"
            else relative_parent
        )
        companion = referenced_file(
            product_root, str(companion_directory / name), format_name=family
        )
        if companion.exists():
            read_xml(companion, format_name=family)


def product_details(
    file_path: PathInput,
) -> tuple[str, list[str], tuple[int, int], dict[str, Path]]:
    """Validate SLC identity and all local files GDAL may open from its XML.

    Args:
        file_path: Main RADARSAT-2 or RCM product.xml file.
    """

    entry = Path(file_path).resolve()
    root = read_xml(entry, format_name="RADARSAT").getroot()
    driver, family, measurement_path, shape = _product_layout(root)

    product_type = value(
        root,
        "imageGenerationParameters/generalProcessingInformation/productType",
    )
    if product_type != "SLC":
        raise ValueError(f"{family} support currently requires an SLC product")
    if min(shape) <= 0:
        raise ValueError(f"Invalid {family} raster dimensions")

    # RCM's metadata/product.xml legitimately references ../imagery within its product.
    product_root = (
        entry.parent.parent
        if entry.parent.name.lower() == "metadata"
        else entry.parent
    )
    relative_parent = entry.parent.relative_to(product_root)
    elements = root.xpath(
        "/".join(
            f"*[local-name()='{part}']"
            for part in measurement_path.split("/")
            if part
        )
    )
    if not 1 <= len(elements) <= MAX_MEASUREMENTS:
        raise ValueError(f"Invalid {family} measurement count")

    labels = []
    measurements = {}

    import rasterio

    for element in elements:
        measurement_name = (element.text or "").strip()

        # Resolve from metadata while enforcing the complete product boundary.
        measurement = referenced_file(
            product_root,
            str(relative_parent / measurement_name),
            format_name=family,
        )
        if (
            measurement.suffix.lower() not in (".tif", ".tiff", ".ntf", ".nitf")
            or not measurement.is_file()
        ):
            raise ValueError(
                f"Missing or unsupported {family} measurement companion"
            )

        file_driver = (
            "GTiff"
            if measurement.suffix.lower() in (".tif", ".tiff")
            else "NITF"
        )
        with rasterio.open(measurement, driver=file_driver) as data:
            if (data.height, data.width) != shape:
                raise ValueError(
                    f"{family} measurement dimensions do not match product.xml"
                )

        polarization = element.get("pole", "").upper()
        if driver == "RCM" and file_driver == "NITF":
            labels = (
                value(root, "sourceAttributes/radarParameters/polarizations")
                .upper()
                .split()
            )
            measurements.update({label: measurement for label in labels})
        else:
            labels.append(polarization)
            measurements[polarization] = measurement

    if driver == "RCM":
        declared = (
            value(root, "sourceAttributes/radarParameters/polarizations")
            .upper()
            .split()
        )
        if set(labels) != set(declared):
            raise ValueError(
                "RCM polarization list does not match its measurements"
            )
        labels = declared

    if (
        not labels
        or len(set(labels)) != len(labels)
        or any(label not in POLARIZATIONS for label in labels)
    ):
        raise ValueError(f"Invalid {family} polarization list")

    _validate_optional_xml(root, product_root, relative_parent, driver, family)

    return driver, labels, shape, measurements


class RadarsatReader:
    """Adapt GDAL's native complex polarizations to Nova's shared SLC operations."""

    reader_type = ReaderType.NATIVE_SLC

    def __init__(
        self, file_path: PathInput, band: int, max_pixels: int
    ) -> None:
        """Open a validated native product and select one complex polarization.

        Args:
            file_path: Local RADARSAT-2 or RCM product.xml path.
            band: One-based polarization selection.
            max_pixels: Maximum source pixels; zero disables the source-pixel limit.
        """

        self.driver, self.labels, self.shape, measurements = product_details(
            file_path
        )
        if type(band) is not int or not 1 <= band <= len(self.labels):
            raise ValueError(
                "RADARSAT polarization is outside the available range"
            )
        if max_pixels and self.shape[0] * self.shape[1] > max_pixels:
            raise ValueError("RADARSAT SLC exceeds maxTiffPixels")

        from readers import get_tiff_reader

        get_tiff_reader()
        from raster.backend.readers.geotiff import GeoTiffReader

        self.raster = GeoTiffReader(
            file_path, max_pixels, band, allow_complex=True, driver=self.driver
        )
        self.samples = self.raster

        try:
            product_dataset = self.raster.dataset
            if product_dataset.count != len(self.labels) or not all(
                dtype.startswith("complex") for dtype in product_dataset.dtypes
            ):
                raise ValueError(
                    "RADARSAT SLC requires one complex band per polarization"
                )

            self.selected = band

            # Native complex TIFF/NITF already has I/Q decoded. Read it directly;
            # product drivers can otherwise reinterpret its real values as packed uint32.
            measurement = measurements[self.labels[band - 1]]
            import rasterio

            with rasterio.open(measurement) as source:
                if all(dtype.startswith("complex") for dtype in source.dtypes):
                    source_band = (
                        band if source.count == len(self.labels) else 1
                    )
                    self.samples = GeoTiffReader(
                        measurement, max_pixels, source_band, allow_complex=True
                    )

        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Expose original stored row/column dimensions."""

        return (self.shape,)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact, bounded source samples from the selected polarization.

        Args:
            rows: Source row slice with a positive stride.
            columns: Source column slice with a positive stride.
            index: Source image index; the selected polarization is index zero.
            squeeze: Whether singleton dimensions may be removed.
        """

        if index != 0:
            raise ValueError("RADARSAT reads require image index zero")

        return self.samples.read(rows, columns, index, squeeze)

    def metadata(self) -> Metadata:
        """Retain native acquisition annotations and state the uncalibrated interpretation."""

        family = "RADARSAT-2" if self.driver == "RS2" else "RCM"

        return {
            **self.raster.dataset.tags(),
            "Format": f"{family} SLC",
            "Polarization": self.labels[self.selected - 1],
            "Values": "Stored complex DN; calibration and noise LUTs are not applied",
            "Calibration": "No RCS, sigma-zero, beta-zero or gamma-zero conversion",
            "Coordinate notice": "Stored source pixel axes; geolocation tiepoints are not converted into separable map axes",
        }

    def axes(self) -> ImageAxes | None:
        """Keep pixel indices for slant-range imagery with geolocation tiepoints."""

        return None

    def output_info(self) -> JsonObject:
        """Expose product polarizations and disable native multi-file cropping."""

        return {
            "supportsCrop": False,
            "rasterBand": self.selected,
            "rasterBandCount": len(self.labels),
            "rasterBandNames": [
                f"{label} ({index})"
                for index, label in enumerate(self.labels, 1)
            ],
        }

    def close(self) -> None:
        """Release the GDAL product and companion measurement handles."""

        if self.samples is not self.raster:
            self.samples.close()
        self.raster.close()
