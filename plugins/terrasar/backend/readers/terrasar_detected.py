"""Detected TerraSAR-X products with native GeoTIFF samples and map coordinates."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from enums import ReaderType

if TYPE_CHECKING:
    from contracts import ImageAxes, JsonObject, Metadata, Samples

from .terrasar import product_layers


class TerraSarDetectedReader:
    """Read one MGD/GEC/EEC polarization without applying radiometric calibration."""

    reader_type = ReaderType.TIFF
    value_label = "Detected amplitude DN"

    def __init__(
        self, entry: Path, band: int, max_pixels: int, product_type: str
    ) -> None:
        """Validate product identity, local companions, dimensions and selected layer.

        Args:
            entry: Main product XML path.
            band: One-based polarization/beam selector.
            max_pixels: Source pixel limit; zero disables the limit.
            product_type: Detected product variant, MGD, GEC or EEC.
        """

        self.info, self.layers, shape = product_layers(entry, product_type)
        if type(band) is not int or not 1 <= band <= len(self.layers):
            raise ValueError("TerraSAR-X layer is outside the available range")

        from readers import get_tiff_reader

        get_tiff_reader()
        from raster.backend.readers.geotiff import GeoTiffReader

        self.selected = band
        self.product_type = product_type
        self.raster = GeoTiffReader(
            self.layers[band - 1][1], max_pixels, driver="GTiff"
        )
        try:
            if self.raster.dataset.count != 1:
                raise ValueError(
                    "TerraSAR-X detected measurements require one real band"
                )
            if self.raster.get_data_size_as_tuple()[0] != shape:
                raise ValueError(
                    "TerraSAR-X XML dimensions do not match GeoTIFF samples"
                )
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return full source dimensions, independent of preview sampling."""

        return self.raster.get_data_size_as_tuple()

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact source samples, excluding GeoTIFF NoData and mask values.

        Args:
            rows: Source row slice with a positive stride.
            columns: Source column slice with a positive stride.
            index: Source image index; selected measurement is index zero.
            squeeze: Whether singleton dimensions may be removed.
        """

        if index != 0:
            raise ValueError("TerraSAR-X reads require image index zero")
        return self.raster.read(rows, columns, index, squeeze)

    def axes(self) -> ImageAxes | None:
        """Use affine map axes for GEC/EEC; retain pixel indices for MGD geometry."""

        return self.raster.axes() if self.product_type != "MGD" else None

    def metadata(self) -> Metadata:
        """Retain raster georeferencing and mission annotations with explicit units."""

        info = {
            **self.raster.metadata(),
            **self.info,
            "Format": f"TerraSAR-X {self.product_type}",
            "Measurement": self.layers[self.selected - 1][0],
            "Values": "Stored detected amplitude DN; scale, offset and calibration factors are not applied",
            "Calibration": "No RCS, sigma-zero, beta-zero or gamma-zero conversion",
            "Geometry": {
                "MGD": "Multi-look detected ground range; not map projected",
                "GEC": "Geocoded ellipsoid corrected; not terrain corrected",
                "EEC": "Enhanced ellipsoid corrected using a terrain model",
            }[self.product_type],
        }
        if not self.axes():
            info["Coordinate notice"] = (
                "Source pixel axes; no separable map coordinates available"
            )
        return info

    def output_info(self) -> JsonObject:
        """Expose native polarization layers and disable multi-file product cropping."""

        return {
            "supportsCrop": False,
            "rasterBand": self.selected,
            "rasterBandCount": len(self.layers),
            "rasterBandNames": [label for label, _ in self.layers],
        }

    def close(self) -> None:
        """Release the selected GeoTIFF dataset."""

        self.raster.close()
