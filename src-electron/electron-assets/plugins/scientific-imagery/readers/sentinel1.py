"""Sentinel-1 Level-1 SAFE products, source measurements, and XML annotations."""

import math
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import unquote, urlsplit
import numpy as np
from lxml import etree


def read_xml(file, limit=50 * 1024 * 1024):
    """Parse bounded local XML without DTDs, network access, or entity expansion."""
    if not file.is_file() or file.stat().st_size > limit:
        raise ValueError(f"Missing or oversized SAFE XML file: {file.name}")
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    tree = etree.parse(str(file), parser)
    if tree.docinfo.doctype:
        raise ValueError("SAFE XML must not contain a document type declaration")
    return tree


def text(tree, section, name):
    """Read one annotation value independently of XML namespace prefixes."""
    return tree.xpath(
        f"string((descendant-or-self::*[local-name()='{section}']/*[local-name()='{name}'])[1])"
    ).strip()


def referenced_file(root, href):
    """Resolve manifest references within their product, rejecting remote/escaped paths."""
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


def measurements(manifest):
    """Find complete, deterministically ordered measurement/annotation pairs in a SAFE product."""
    root = manifest.parent.resolve()
    tree = read_xml(manifest, 20 * 1024 * 1024)
    families = tree.xpath(
        "//*[local-name()='platform']/*[local-name()='familyName']/text()"
    )
    if not any(value.strip().upper() == "SENTINEL-1" for value in families):
        raise ValueError(
            "Expected a Sentinel-1 SAFE manifest (not Sentinel-2 or another SAFE product)"
        )
    locations = tree.xpath(
        "//*[local-name()='dataObject']//*[local-name()='fileLocation']/@href"
    )
    if not locations or len(locations) > 10000:
        raise ValueError("Invalid SAFE manifest file count")
    files = sorted(set(referenced_file(root, href) for href in locations))
    images = [
        file
        for file in files
        if file.parent.name.lower() == "measurement"
        and file.suffix.lower() in (".tif", ".tiff")
    ]
    if not images or len(images) > 4096:
        raise ValueError("SAFE contains no supported Level-1 TIFF measurements")
    products = []
    for file in images:
        annotation = next(
            (
                item
                for item in files
                if item.parent.name.lower() == "annotation"
                and item.name.lower() == file.stem.lower() + ".xml"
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
        if not mission.startswith("S1") or kind not in ("GRD", "SLC"):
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


def open_reader(file_path, selection=1, max_pixels=1_000_000_000):
    """Open one SAFE measurement with exact samples and product-level metadata."""
    # TIFF and SAFE share the windowed raster reader; ordinary SAR formats do
    # not load Rasterio or depend on a sibling Raster plugin.
    from readers import get_tiff_reader

    get_tiff_reader()
    from raster.readers.geotiff import GeoTiffReader

    class SentinelReader(GeoTiffReader):
        """A windowed GRD/SLC measurement selected within a manifest-backed product."""

        def __init__(self):
            """Validate the product, selected measurement, source dimensions, and burst masks."""
            manifest = Path(file_path).resolve()
            self.products = measurements(manifest)
            if type(selection) is not int or not 1 <= selection <= len(self.products):
                raise ValueError(
                    "Sentinel-1 measurement is outside the available range"
                )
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
                self.reader_type = "SENTINEL1" if self.is_complex else "TIFF"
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
                self.valid_samples = self.burst_mask(xml, width, height)
                self.value_label = "Detected amplitude (uncalibrated DN)"
            except Exception:
                self.close()
                raise

        def burst_mask(self, xml, width, height):
            """Validate TOPSAR SLC first/last-valid-sample bounds for each source line."""
            bursts = xml.xpath("//*[local-name()='burstList']/*[local-name()='burst']")
            if not bursts:
                return None
            lines = int(text(xml, "swathTiming", "linesPerBurst"))
            if lines < 1 or lines * len(bursts) != height:
                raise ValueError("Invalid Sentinel-1 burst line count")
            bounds = []
            for burst in bursts:
                first = [
                    int(value)
                    for value in text(burst, "burst", "firstValidSample").split()
                ]
                last = [
                    int(value)
                    for value in text(burst, "burst", "lastValidSample").split()
                ]
                if len(first) != lines or len(last) != lines:
                    raise ValueError("Invalid Sentinel-1 burst valid-sample count")
                for low, high in zip(first, last):
                    if (low, high) != (-1, -1) and not 0 <= low <= high < width:
                        raise ValueError("Invalid Sentinel-1 burst valid-sample bounds")
                    bounds.append((low, high))
            return bounds

        def read(self, rows, columns, index=0, squeeze=False):
            """Read exact samples and exclude burst padding without resampling or debursting."""
            values = super().read(rows, columns, index, squeeze)
            if self.valid_samples is not None:
                source_rows = range(*rows.indices(self.dataset.height))
                source_columns = np.arange(*columns.indices(self.dataset.width))
                for output_row, source_row in enumerate(source_rows):
                    low, high = self.valid_samples[source_row]
                    values[
                        output_row, (source_columns < low) | (source_columns > high)
                    ] = np.nan
            return values

        def axes(self):
            """Keep pixel axes: the annotation's geolocation grid is not an affine map."""
            return None

        def output_info(self):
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

        def metadata(self):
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
            grid = xml.xpath(
                "//*[local-name()='geolocationGridPointList']/*[local-name()='geolocationGridPoint']"
            )
            info["Geolocation grid"] = (
                f"{len(grid)} points (WGS 84)" if grid else "Not supplied"
            )
            for field, label in (
                ("latitude", "Latitude range"),
                ("longitude", "Longitude range"),
            ):
                if grid:
                    values = [
                        float(text(point, "geolocationGridPoint", field))
                        for point in grid
                    ]
                    if not all(math.isfinite(value) for value in values):
                        raise ValueError("Invalid SAFE geolocation grid")
                    info[label] = f"{min(values):g} to {max(values):g} degrees"
            return info

        def crop(self, *args):
            """Reject native SAFE crops instead of discarding product/burst annotations."""
            raise ValueError(
                "Native SAFE cropping is not supported; export a display raster instead"
            )

    return SentinelReader()


def complex_metadata(reader):
    """Adapt an SLC measurement to uncalibrated complex scaling without SICD geometry."""
    height, width = reader.get_data_size_as_tuple()[0]
    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width), sentinel1=reader
    )
