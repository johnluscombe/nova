"""Windowed vendor-native Capella TIFF and ICEYE HDF5/complex COG samples."""

from __future__ import annotations

import json
import math
from types import SimpleNamespace
from typing import TYPE_CHECKING, Final

import numpy as np
from constants import MAX_SIDECAR_BYTES
from enums import ReaderType

if TYPE_CHECKING:
    import rasterio
    from contracts import (
        ImageAxes,
        JsonObject,
        Metadata,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )


ICEYE_REAL_DATASET: Final = "s_i"
ICEYE_IMAGINARY_DATASET: Final = "s_q"
ICEYE_SATELLITE_FIELD: Final = "satellite_name"


MAX_JSON = MAX_SIDECAR_BYTES


def json_object(value: str | bytes) -> JsonObject:
    """Decode bounded vendor JSON without accepting non-object metadata.

    Args:
        value: Value to validate or interpret.
    """

    if len(value) > MAX_JSON:
        raise ValueError("Native SLC metadata exceeds 5 MB")

    result = json.loads(value)
    if not isinstance(result, dict):
        raise ValueError("Native SLC metadata must be an object")

    return result


def tiff_metadata(
    dataset: rasterio.io.DatasetReader,
) -> tuple[str | None, JsonObject]:
    """Read embedded metadata and GDAL tags; never follow sidecars or asset URLs.

    Args:
        dataset: Opened GDAL raster dataset.
    """

    tags = dataset.tags()

    for namespace in ("sar", "iceye"):
        tags.update(
            {
                f"{namespace}:{key}": value
                for key, value in dataset.tags(ns=namespace).items()
            }
        )

    # Some GDAL versions expose a colon-qualified item as namespace=key=value.
    for namespace in ("sar", "iceye"):
        item = tags.get(namespace, "")
        if "=" in item:
            key, value = item.split("=", 1)
            tags[f"{namespace}:{key}"] = value

    description = tags.get("TIFFTAG_IMAGEDESCRIPTION", "")
    metadata = {}
    if description.lstrip().startswith("{"):
        metadata = json_object(description)

    properties = metadata.get("properties", metadata)
    if not isinstance(properties, dict):
        properties = {}

    # GDAL exposes STAC-style keys as TIFF metadata items as well as JSON objects.
    properties = {**tags, **properties}
    collect = metadata.get("collect", {})
    if not isinstance(collect, dict):
        collect = {}

    image = collect.get("image", {})
    if not isinstance(image, dict):
        image = {}

    if str(properties.get("constellation", "")).upper() == "ICEYE" or str(
        properties.get("platform", "")
    ).upper().startswith("ICEYE"):
        kind = str(properties.get("sar:product_type", "")).upper()
        return ("ICEYE" if kind in ("SLC", "SLC-COG") else None), properties

    # Capella extended metadata embeds collect.image and a root product type.
    kind = str(metadata.get("product_type", "")).upper()
    capella = str(
        metadata.get("satellite", metadata.get("platform", ""))
    ).upper()
    if kind in ("SLC", "GEC", "GEO") and (
        collect or capella.startswith("CAPELLA")
    ):
        return "Capella", {**metadata, **collect, **image}

    return None, properties


def probe_tiff(file_path: PathInput) -> bool:
    """Identify native vendor TIFFs cheaply without reading image pixels.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    import rasterio

    with rasterio.open(file_path) as dataset:
        vendor, _ = tiff_metadata(dataset)
        return vendor is not None


def positive(value: object) -> float | None:
    """Return finite positive physical spacing, otherwise leave axes as pixels.

    Args:
        value: Value to validate or interpret.
    """

    try:
        number = float(value)
        return number if math.isfinite(number) and number > 0 else None
    except (ValueError, TypeError):
        return None


class NativeSlc:
    """Common source contract with uncalibrated complex scaling and conservative axes."""

    reader_type = ReaderType.NATIVE_SLC

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Expose the stored raster shape without transposition or resampling."""

        return (self.shape,)

    def output_info(self) -> JsonObject:
        """Disable native cropping because vendor metadata cannot be regenerated."""

        return {"supportsCrop": False}

    def metadata(self) -> Metadata:
        """Explain numerical meaning and retain useful collection metadata."""

        info = {
            "Format": f"{self.vendor} SLC",
            "Container": self.container,
            "Values": "Stored complex DN; vendor calibration factors are not applied",
            "Calibration": "Uncalibrated; no RCS, sigma-zero, beta-zero, or gamma-zero conversion",
            "Orientation": "Original file row/column order; no rotation or transpose",
            "Coordinate notice": "Source pixel axes; no geocoding or ground projection",
        }

        for name in (
            ICEYE_SATELLITE_FIELD,
            "product_name",
            "polarization",
            "acquisition_start_utc",
            "acquisition_end_utc",
            "platform",
            "sar:polarizations",
            "start_datetime",
            "end_datetime",
            "sar:observation_direction",
            "iceye:orientation",
            "calibration_factor",
            "iceye:calibration_factor",
            "scale_factor",
            "start_timestamp",
            "stop_timestamp",
            "radiometry",
            "calibration",
        ):
            if name in self.info:
                value = self.info[name]
                info[name] = (
                    json.dumps(value)
                    if isinstance(value, (dict, list))
                    else str(value)
                )

        if self.axes():
            info["Coordinate notice"] = (
                "Relative source distances from the first sample; not map coordinates or absolute range"
            )

        return info

    def axes(self) -> ImageAxes | None:
        """Keep pixel axes unless independent physical coordinate directions are known."""

        if self.vendor == "Capella":
            row = positive(self.info.get("pixel_spacing_row"))
            column = positive(self.info.get("pixel_spacing_column"))
            labels = ("Azimuth distance", "Slant-range distance")
            geometry = self.info.get("image_geometry", {})
            if (
                not isinstance(geometry, dict)
                or geometry.get("type") != "slant_plane"
            ):
                return None
        elif self.container == "HDF5 I/Q":
            row = positive(self.info.get("azimuth_spacing"))
            column = positive(self.info.get("range_spacing"))
            labels = ("Azimuth distance", "Slant-range distance")
        elif self.info.get("iceye:orientation") == "shadows-down":
            row = positive(self.info.get("sar:pixel_spacing_range"))
            column = positive(self.info.get("sar:pixel_spacing_azimuth"))
            labels = ("Slant-range distance", "Azimuth distance")
        else:
            return None

        if row is None or column is None:
            return None

        return {
            "row": {
                "label": labels[0],
                "unit": "m",
                "origin": 0,
                "spacing": row,
            },
            "column": {
                "label": labels[1],
                "unit": "m",
                "origin": 0,
                "spacing": column,
            },
        }


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Supply complex dimensions without inventing SICD geometry or calibration.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    height, width = reader.shape

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width),
        native_slc=reader,
    )


def open_tiff(file_path: PathInput, max_pixels: int) -> Reader | None:
    """Open a recognized native TIFF, returning None for ordinary raster products.

    Args:
        file_path: Local source product path; the input is never overwritten.
        max_pixels: Maximum width × height; zero disables the source-pixel limit.
    """

    from readers import get_tiff_reader

    get_tiff_reader()
    from raster.backend.readers.geotiff import GeoTiffReader

    class VendorTiff(NativeSlc, GeoTiffReader):
        """Read the actual complex measurement band, never the amplitude browse band."""

        def __init__(self) -> None:
            """Open the captured vendor source and validate its complex measurement band."""

            GeoTiffReader.__init__(
                self, file_path, max_pixels, allow_complex=True
            )

            try:
                self.vendor, self.info = tiff_metadata(self.dataset)
                if self.vendor is None:
                    raise ValueError("Not a native vendor SLC")

                bands = [
                    i + 1
                    for i, dtype in enumerate(self.dataset.dtypes)
                    if dtype.startswith("complex")
                ]
                # ICEYE's first band may be a browse amplitude; the measurement is band 2.
                if (
                    self.vendor == "ICEYE"
                    and self.dataset.count == 2
                    and 2 in bands
                ):
                    band = 2
                elif self.dataset.count == 1 and bands == [1]:
                    band = 1
                else:
                    raise ValueError(
                        f"{self.vendor} SLC requires an explicit complex measurement band; "
                        "real-valued amplitude/encoded-phase layouts are not yet supported"
                    )

                for key, expected in (
                    ("rows", self.dataset.height),
                    ("columns", self.dataset.width),
                ):
                    if (
                        self.vendor == "Capella"
                        and key in self.info
                        and self.info[key] != expected
                    ):
                        raise ValueError(
                            "Capella annotated dimensions do not match TIFF samples"
                        )

                self.band = band
                self.sample_dtype = np.complex128
                self.shape = (self.dataset.height, self.dataset.width)
                self.container = f"TIFF / COG, complex band {band}"
            except Exception:
                self.close()
                raise

    import rasterio

    with rasterio.open(file_path) as dataset:
        vendor, info = tiff_metadata(dataset)

    if vendor == "Capella" and info.get("product_type", "").upper() in (
        "GEC",
        "GEO",
    ):
        from .capella_detected import CapellaDetectedReader

        return CapellaDetectedReader(file_path, max_pixels)

    return VendorTiff() if vendor else None


class IceyeHdf5(NativeSlc):
    """Read legacy ICEYE s_i + j*s_q in bounded source windows."""

    vendor = "ICEYE"
    container = "HDF5 I/Q"

    def __init__(self, file_path: PathInput, max_pixels: int) -> None:
        """Validate identity, local datasets, dimensions, and numerical encodings.

        Args:
            file_path: Local source product path; the input is never overwritten.
            max_pixels: Maximum width × height; zero disables the source-pixel limit.
        """

        import h5py

        from .nisar import local, scalar

        self.file = h5py.File(file_path, "r")

        try:
            satellite = scalar(self.file, ICEYE_SATELLITE_FIELD, "")
            product = scalar(self.file, "product_name", "")
            if not satellite.upper().startswith("ICEYE") or not product:
                raise ValueError(
                    "Expected an ICEYE SLC product with satellite_name and product_name"
                )

            self.i, self.q = (
                local(self.file, ICEYE_REAL_DATASET),
                local(self.file, ICEYE_IMAGINARY_DATASET),
            )

            for data in (self.i, self.q):
                if (
                    not isinstance(data, h5py.Dataset)
                    or data.ndim != 2
                    or data.dtype.kind not in "fi"
                    or data.dtype.itemsize not in (2, 4, 8)
                ):
                    raise ValueError(
                        "ICEYE SLC requires two real numeric I/Q datasets"
                    )

            if self.i.shape != self.q.shape or min(self.i.shape) <= 0:
                raise ValueError(
                    "ICEYE I/Q dimensions must match and be nonempty"
                )

            self.shape = self.i.shape
            if max_pixels and math.prod(self.shape) > max_pixels:
                raise ValueError("ICEYE SLC exceeds maxTiffPixels")

            for name, expected in (
                ("number_of_azimuth_samples", self.shape[0]),
                ("number_of_range_samples", self.shape[1]),
            ):
                value = scalar(self.file, name, "")
                if value and float(value) != expected:
                    raise ValueError(
                        "ICEYE annotated dimensions do not match I/Q arrays"
                    )

            self.info = {
                name: scalar(self.file, name)
                for name in (
                    ICEYE_SATELLITE_FIELD,
                    "product_name",
                    "polarization",
                    "acquisition_start_utc",
                    "acquisition_end_utc",
                    "calibration_factor",
                    "azimuth_spacing",
                    "range_spacing",
                )
            }
        except Exception:
            self.close()
            raise

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read a bounded row at a time, casting integer components before arithmetic.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        row_start, row_stop, row_step = rows.indices(self.shape[0])
        column_start, column_stop, column_step = columns.indices(self.shape[1])
        if row_step <= 0 or column_step <= 0:
            raise ValueError("ICEYE reads require positive strides")

        row_indices = range(row_start, row_stop, row_step)
        column_indices = range(column_start, column_stop, column_step)
        output = np.empty(
            (len(row_indices), len(column_indices)), dtype=np.complex128
        )

        for output_row, row in enumerate(row_indices):
            real_values = self.i[
                row, column_start:column_stop:column_step
            ].astype("float64")
            imaginary_values = self.q[
                row, column_start:column_stop:column_step
            ].astype("float64")
            output[output_row] = real_values + 1j * imaginary_values

        return output

    def close(self) -> None:
        """Release the HDF5 source after each isolated worker request."""

        self.file.close()


def is_iceye_hdf5(file_path: PathInput) -> bool:
    """Distinguish legacy ICEYE metadata from NISAR and unrelated HDF5 arrays.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    import h5py

    from .nisar import scalar

    with h5py.File(file_path, "r") as source:
        return (
            scalar(source, ICEYE_SATELLITE_FIELD, "")
            .upper()
            .startswith("ICEYE")
        )
