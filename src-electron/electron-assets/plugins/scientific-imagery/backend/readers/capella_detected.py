"""Native Capella GEC/GEO detected GeoTIFF values and acquisition annotations."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from enums import ReaderType

from .native_slc import tiff_metadata

if TYPE_CHECKING:
    from contracts import ImageAxes, JsonObject, Metadata, PathInput, Samples


class CapellaDetectedReader:
    """Expose stored detected samples without inferring calibrated backscatter."""

    reader_type = ReaderType.TIFF
    value_label = "Capella detected DN (stored values)"

    def __init__(self, file_path: PathInput, max_pixels: int) -> None:
        """Validate embedded product identity, real samples and annotated dimensions.

        Args:
            file_path: Local Capella GEC/GEO GeoTIFF with embedded extended metadata.
            max_pixels: Source pixel limit; zero disables the limit.
        """

        from readers import get_tiff_reader

        get_tiff_reader()
        from raster.backend.readers.geotiff import GeoTiffReader

        self.raster = GeoTiffReader(file_path, max_pixels, driver="GTiff")
        try:
            vendor, self.info = tiff_metadata(self.raster.dataset)
            self.kind = str(self.info.get("product_type", "")).upper()
            if vendor != "Capella" or self.kind not in ("GEC", "GEO"):
                raise ValueError("Expected a native Capella GEC or GEO product")
            if self.raster.dataset.count != 1:
                raise ValueError(
                    "Capella GEC/GEO requires one real detected band"
                )
            for name, expected in (
                ("rows", self.raster.dataset.height),
                ("columns", self.raster.dataset.width),
            ):
                if name in self.info and self.info[name] != expected:
                    raise ValueError(
                        "Capella annotated dimensions do not match TIFF samples"
                    )
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return source dimensions independently of preview sampling."""

        return self.raster.get_data_size_as_tuple()

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact bounded source samples with NoData and validity masks excluded.

        Args:
            rows: Source row slice with a positive stride.
            columns: Source column slice with a positive stride.
            index: Image index, which must be zero.
            squeeze: Whether singleton dimensions may be removed.
        """

        if index != 0:
            raise ValueError("Capella reads require image index zero")
        return self.raster.read(rows, columns, index, squeeze)

    def axes(self) -> ImageAxes | None:
        """Use pixel-center map axes only when supported by the source GeoTIFF."""

        return self.raster.axes()

    def metadata(self) -> Metadata:
        """Retain acquisition, georeferencing and radiometry without applying factors."""

        info = {
            **self.raster.metadata(),
            "Format": f"Capella {self.kind}",
            "Product type": self.kind,
            "Values": "Stored detected DN; vendor scale_factor and GeoTIFF scale/offset are not applied",
            "Calibration": "No additional radiometric conversion performed by Nova; source radiometry retained as metadata",
            "Geometry": "Ellipsoid corrected; no terrain correction"
            if self.kind == "GEC"
            else "Terrain corrected by the producer using a DEM",
            "Orientation": "Original stored row/column order; no resampling or reprojection",
        }
        for name in (
            "satellite",
            "platform",
            "product_name",
            "polarization",
            "start_timestamp",
            "stop_timestamp",
            "pixel_spacing_row",
            "pixel_spacing_column",
            "scale_factor",
            "radiometry",
            "calibration",
            "image_geometry",
            "azimuth_looks",
            "range_looks",
            "enl",
        ):
            if name in self.info:
                value = self.info[name]
                info[name] = (
                    json.dumps(value)
                    if isinstance(value, (dict, list))
                    else str(value)
                )
        return info

    def output_info(self) -> JsonObject:
        """Disable native-product cropping that would leave stale embedded metadata."""

        return {"supportsCrop": False}

    def close(self) -> None:
        """Release the source dataset after each worker operation."""

        self.raster.close()
