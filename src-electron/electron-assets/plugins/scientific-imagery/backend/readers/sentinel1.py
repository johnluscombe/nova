"""Sentinel-1 Level-1 SAFE products, source measurements, and XML annotations."""

from __future__ import annotations

import math
from pathlib import Path
from types import SimpleNamespace
from typing import TYPE_CHECKING, Final
from urllib.parse import unquote, urlsplit

import numpy as np
from constants import DEFAULT_SOURCE_PIXEL_LIMIT
from enums import ReaderType
from lxml import etree

if TYPE_CHECKING:
    from typing import Any

    from contracts import (
        ImageAxes,
        JsonObject,
        Metadata,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )


SAFE_PLATFORM_FAMILY: Final = "SENTINEL-1"
SAFE_MISSION_PREFIX: Final = "S1"
SAFE_MEASUREMENT_DIRECTORY: Final = "measurement"
SAFE_ANNOTATION_DIRECTORY: Final = "annotation"
SAFE_ANNOTATION_SUFFIX: Final = ".xml"
SAFE_PLATFORM_FAMILIES_XPATH: Final = (
    "//*[local-name()='platform']/*[local-name()='familyName']/text()"
)
SAFE_FILE_REFERENCES_XPATH: Final = (
    "//*[local-name()='dataObject']//*[local-name()='fileLocation']/@href"
)
SAFE_BURSTS_XPATH: Final = "//*[local-name()='burstList']/*[local-name()='burst']"
SAFE_GEOLOCATION_POINTS_XPATH: Final = "//*[local-name()='geolocationGridPointList']/*[local-name()='geolocationGridPoint']"
SAFE_ANNOTATION_VALUE_XPATH: Final = (
    "string((descendant-or-self::*[local-name()='{section}']"
    "/*[local-name()='{name}'])[1])"
)
SAFE_MAX_XML_BYTES: Final = 50 * 1024 * 1024
SAFE_MAX_MANIFEST_BYTES: Final = 20 * 1024 * 1024
SAFE_MAX_FILE_REFERENCES: Final = 10_000
SAFE_MAX_MEASUREMENTS: Final = 4096


def read_xml(file: Path, limit: int = SAFE_MAX_XML_BYTES) -> etree._ElementTree:
    """Parse bounded local XML without DTDs, network access, or entity expansion.

    Args:
        file: Local file being inspected.
        limit: Maximum permitted XML file size in bytes.
    """

    if not file.is_file() or file.stat().st_size > limit:
        raise ValueError(f"Missing or oversized SAFE XML file: {file.name}")

    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    tree = etree.parse(str(file), parser)
    if tree.docinfo.doctype:
        raise ValueError("SAFE XML must not contain a document type declaration")

    return tree


def text(tree: etree._ElementTree | etree._Element, section: str, name: str) -> str:
    """Read one annotation value independently of XML namespace prefixes.

    Args:
        tree: Parsed local XML document.
        section: XML element containing the requested field.
        name: Metadata or dataset field name.
    """

    query = SAFE_ANNOTATION_VALUE_XPATH.format(section=section, name=name)

    return tree.xpath(query).strip()


def referenced_file(root: Path, href: str) -> Path:
    """Resolve manifest references within their product, rejecting remote/escaped paths.

    Args:
        root: Owning product directory or HDF5 container.
        href: Manifest reference to a local product file.
    """

    address = urlsplit(href)
    if address.scheme or address.netloc or address.query or address.fragment:
        raise ValueError("SAFE references must be local product files")

    name = unquote(address.path).replace("\\", "/")
    if not name or name.startswith("/") or ":" in name or "\0" in name:
        raise ValueError("Unsafe SAFE file reference")

    file = (root / name).resolve()
    if not file.is_relative_to(root):
        raise ValueError("SAFE file reference escapes the product directory")

    return file


def measurements(manifest: Path) -> list[dict[str, Any]]:
    """Find complete, deterministically ordered measurement/annotation pairs in a SAFE product.

    Args:
        manifest: Local SAFE manifest describing the product files.
    """

    root = manifest.parent.resolve()
    tree = read_xml(manifest, SAFE_MAX_MANIFEST_BYTES)
    families = tree.xpath(SAFE_PLATFORM_FAMILIES_XPATH)
    if not any(value.strip().upper() == SAFE_PLATFORM_FAMILY for value in families):
        raise ValueError(
            "Expected a Sentinel-1 SAFE manifest (not Sentinel-2 or another SAFE product)"
        )

    locations = tree.xpath(SAFE_FILE_REFERENCES_XPATH)
    if not locations or len(locations) > SAFE_MAX_FILE_REFERENCES:
        raise ValueError("Invalid SAFE manifest file count")

    files = sorted(set(referenced_file(root, href) for href in locations))
    images = [
        file
        for file in files
        if file.parent.name.lower() == SAFE_MEASUREMENT_DIRECTORY
        and file.suffix.lower() in (".tif", ".tiff")
    ]
    if not images or len(images) > SAFE_MAX_MEASUREMENTS:
        raise ValueError("SAFE contains no supported Level-1 TIFF measurements")

    products = []

    for file in images:
        annotation = next(
            (
                item
                for item in files
                if item.parent.name.lower() == SAFE_ANNOTATION_DIRECTORY
                and item.name.lower() == file.stem.lower() + SAFE_ANNOTATION_SUFFIX
            ),
            None,
        )
        if annotation is None:
            raise ValueError(f"Missing SAFE annotation for {file.name}")

        document = read_xml(annotation)
        mission, kind = (
            text(document, "adsHeader", "missionId"),
            text(document, "adsHeader", "productType"),
        )
        if not mission.startswith(SAFE_MISSION_PREFIX) or kind not in ("GRD", "SLC"):
            raise ValueError(
                "Only Sentinel-1 Level-1 GRD and SLC SAFE products are supported"
            )

        swath, polarization = (
            text(document, "adsHeader", "swath"),
            text(document, "adsHeader", "polarisation"),
        )
        if polarization not in ("VV", "VH", "HH", "HV") or not swath:
            raise ValueError("Invalid Sentinel-1 swath or polarization annotation")

        products.append(
            dict(
                file=file,
                annotation=annotation,
                kind=kind,
                mission=mission,
                swath=swath,
                polarization=polarization,
                label=f"{swath} / {polarization} · {file.stem}",
            )
        )

    return products


from readers import get_tiff_reader

get_tiff_reader()
from raster.backend.readers.geotiff import GeoTiffReader


class SentinelReader(GeoTiffReader):
    """A windowed GRD/SLC measurement selected within a manifest-backed product."""

    def __init__(self, file_path: PathInput, selection: int, max_pixels: int) -> None:
        """Validate the selected SAFE measurement and its burst annotations.

        Args:
            file_path: Local SAFE manifest path.
            selection: One-based measurement choice.
            max_pixels: Source-pixel limit; zero disables the limit.
        """

        manifest = Path(file_path).resolve()
        self.products = measurements(manifest)
        if type(selection) is not int or not 1 <= selection <= len(self.products):
            raise ValueError("Sentinel-1 measurement is outside the available range")

        self.selection = selection
        self.product = self.products[selection - 1]
        self.product["xml"] = read_xml(self.product["annotation"])
        self.is_complex = self.product["kind"] == "SLC"
        from readers import TIFF_SIGNATURES

        with self.product["file"].open("rb") as source:
            if source.read(4) not in TIFF_SIGNATURES:
                raise ValueError("SAFE measurement must be a TIFF file")

        super().__init__(
            str(self.product["file"]), max_pixels, allow_complex=self.is_complex
        )

        try:
            self.reader_type = (
                ReaderType.SENTINEL1 if self.is_complex else ReaderType.TIFF
            )
            actual_complex = self.dataset.dtypes[0].startswith("complex")
            if actual_complex != self.is_complex or self.dataset.count != 1:
                raise ValueError(
                    "SAFE measurement sample type does not match its GRD/SLC annotation"
                )

            xml = self.product["xml"]
            width = int(text(xml, "imageInformation", "numberOfSamples"))
            height = int(text(xml, "imageInformation", "numberOfLines"))
            if (width, height) != (self.dataset.width, self.dataset.height):
                raise ValueError(
                    "SAFE annotation dimensions do not match the measurement TIFF"
                )

            self.valid_samples = self._burst_mask(xml, width, height)
            self.value_label = "Detected amplitude (uncalibrated DN)"
        except Exception:
            self.close()
            raise

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact samples and exclude burst padding without resampling or debursting.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        values = super().read(rows, columns, index, squeeze)
        if self.valid_samples is not None:
            source_rows = range(*rows.indices(self.dataset.height))
            source_columns = np.arange(*columns.indices(self.dataset.width))

            for output_row, source_row in enumerate(source_rows):
                low, high = self.valid_samples[source_row]
                values[output_row, (source_columns < low) | (source_columns > high)] = (
                    np.nan
                )

        return values

    def axes(self) -> ImageAxes | None:
        """Keep pixel axes: the annotation's geolocation grid is not an affine map."""

        return None

    def output_info(self) -> JsonObject:
        """Expose product-wide measurement choices through the existing source selector."""

        return {
            "rasterBand": self.selection,
            "rasterBandCount": len(self.products),
            "rasterBandNames": [
                f"{item['swath']} / {item['polarization']} ({index + 1})"
                for index, item in enumerate(self.products)
            ],
            "supportsCrop": False,
        }

    def metadata(self) -> Metadata:
        """Report acquisition and sample metadata without implying calibration or reprojection."""

        product = self.product
        xml = product["xml"]
        info = {
            "Format": f"Sentinel-1 {product['kind']}",
            "Mission": product["mission"],
            "Swath": product["swath"],
            "Polarization": product["polarization"],
            "Measurement": f"{self.selection} of {len(self.products)}",
            "Measurement file": product["file"].name,
            "Pixel type": self.dataset.dtypes[0],
            "Calibration": "Uncalibrated source samples; calibration/noise LUTs are not applied",
            "Coordinate notice": "Pixel axes; SAFE geolocation grid is retained as metadata, not an affine map",
            "Validity": "TIFF masks and annotated burst valid-sample bounds; no debursting",
        }

        for label, section, field in (
            ("Acquisition start", "adsHeader", "startTime"),
            ("Acquisition stop", "adsHeader", "stopTime"),
            ("Absolute orbit", "adsHeader", "absoluteOrbitNumber"),
            ("Mode", "adsHeader", "mode"),
            ("Range pixel spacing (m)", "imageInformation", "rangePixelSpacing"),
            (
                "Azimuth pixel spacing (m)",
                "imageInformation",
                "azimuthPixelSpacing",
            ),
            ("Orbit direction", "productInformation", "pass"),
        ):
            value = text(xml, section, field)
            if value:
                info[label] = value

        grid = xml.xpath(SAFE_GEOLOCATION_POINTS_XPATH)
        info["Geolocation grid"] = (
            f"{len(grid)} points (WGS 84)" if grid else "Not supplied"
        )

        for field, label in (
            ("latitude", "Latitude range"),
            ("longitude", "Longitude range"),
        ):
            if grid:
                values = [
                    float(text(point, "geolocationGridPoint", field)) for point in grid
                ]
                if not all(math.isfinite(value) for value in values):
                    raise ValueError("Invalid SAFE geolocation grid")

                info[label] = f"{min(values):g} to {max(values):g} degrees"

        return info

    def crop(self, *args: object) -> None:
        """Reject native SAFE crops instead of discarding product/burst annotations.

        Args:
            args: Unused crop request; native product cropping is unavailable.
        """

        raise ValueError(
            "Native SAFE cropping is not supported; export a display raster instead"
        )

    def _burst_mask(
        self, xml: etree._ElementTree, width: int, height: int
    ) -> list[tuple[int, int]] | None:
        """Validate TOPSAR SLC first/last-valid-sample bounds for each source line.

        Args:
            xml: Parsed measurement annotation.
            width: Source or output column count.
            height: Source or output row count.
        """

        bursts = xml.xpath(SAFE_BURSTS_XPATH)
        if not bursts:
            return None

        lines = int(text(xml, "swathTiming", "linesPerBurst"))
        if lines < 1 or lines * len(bursts) != height:
            raise ValueError("Invalid Sentinel-1 burst line count")

        bounds = []

        for burst in bursts:
            first = [
                int(value) for value in text(burst, "burst", "firstValidSample").split()
            ]
            last = [
                int(value) for value in text(burst, "burst", "lastValidSample").split()
            ]
            if len(first) != lines or len(last) != lines:
                raise ValueError("Invalid Sentinel-1 burst valid-sample count")

            for low, high in zip(first, last):
                if (low, high) != (-1, -1) and not 0 <= low <= high < width:
                    raise ValueError("Invalid Sentinel-1 burst valid-sample bounds")

                bounds.append((low, high))

        return bounds


def open_reader(
    file_path: PathInput,
    selection: int = 1,
    max_pixels: int = DEFAULT_SOURCE_PIXEL_LIMIT,
) -> Reader:
    """Open one SAFE measurement with exact samples and product-level metadata.

    Args:
        file_path: Local source product path; the input is never overwritten.
        selection: One-based product layer or measurement index.
        max_pixels: Maximum width × height; zero disables the source-pixel limit.
    """

    return SentinelReader(file_path, selection, max_pixels)


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Adapt an SLC measurement to uncalibrated complex scaling without SICD geometry.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    height, width = reader.get_data_size_as_tuple()[0]

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width), sentinel1=reader
    )
