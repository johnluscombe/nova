"""JPEG 2000 source samples, RGB previews, and optional embedded map coordinates."""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np
import rasterio
from rasterio.enums import ColorInterp

from .geotiff import GeoTiffReader

if TYPE_CHECKING:
    from contracts import JsonObject, Metadata, PathInput, Samples

EXTENSIONS = frozenset({".jp2", ".j2k", ".j2c", ".jpc"})
DRIVER = "JP2OpenJPEG"


class Jpeg2000Reader(GeoTiffReader):
    """Reuse bounded numerical reads while retaining byte RGB/RGBA display colors."""

    format_name = "JPEG 2000"

    def __init__(
        self, file_path: PathInput, max_pixels: int, selection: int = 1
    ) -> None:
        """Open one JPEG 2000 view, validating the decoder and selected bands.

        Args:
            file_path: Local JP2 container or raw JPEG 2000 codestream.
            max_pixels: Source pixel limit; zero disables the limit.
            selection: One-based display view or numerical source band.
        """
        with rasterio.Env() as environment:
            if DRIVER not in environment.drivers():
                raise ValueError(
                    "JPEG 2000 requires Rasterio's JP2OpenJPEG driver; update Nova's Python runtime"
                )
        super().__init__(file_path, max_pixels, driver=DRIVER)
        try:
            with open(file_path, "rb") as source:
                self.container = (
                    "JP2"
                    if source.read(12) == b"\x00\x00\x00\x0cjP  \r\n\x87\n"
                    else "Raw codestream"
                )
            self.color_bands = [
                self.dataset.colorinterp.index(color) + 1
                for color in (
                    ColorInterp.red,
                    ColorInterp.green,
                    ColorInterp.blue,
                )
                if color in self.dataset.colorinterp
            ]
            self.has_composite = len(self.color_bands) == 3 and all(
                self.dataset.dtypes[band - 1] == "uint8"
                for band in range(1, self.dataset.count + 1)
            )
            self.selection = selection
            count = self.dataset.count + int(self.has_composite)
            if type(selection) is not int or not 1 <= selection <= count:
                raise ValueError(
                    "JPEG 2000 view is outside the available band range"
                )
            self.composite = self.has_composite and selection == 1
            self.band = max(1, selection - int(self.has_composite))
        except Exception:
            self.close()
            raise

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read numerical bands or a bounded RGB composite at exact sample positions.

        Args:
            rows: Source row slice and stride.
            columns: Source column slice and stride.
            index: Source image index, which must be zero.
            squeeze: Whether singleton source dimensions may be removed.
        """
        if not self.composite:
            return super().read(rows, columns, index, squeeze)
        original = self.band
        channels = []
        try:
            bands = list(self.color_bands)
            if ColorInterp.alpha in self.dataset.colorinterp:
                bands.append(
                    self.dataset.colorinterp.index(ColorInterp.alpha) + 1
                )
            for band in bands:
                self.band = band
                channels.append(super().read(rows, columns, index, False))
        finally:
            self.band = original
        samples = np.stack(channels, axis=-1)
        invalid = ~np.isfinite(samples).all(axis=-1)
        pixels = np.nan_to_num(samples).astype(np.uint8)
        if invalid.any():
            if pixels.shape[-1] == 3:
                pixels = np.concatenate(
                    (
                        pixels,
                        np.full((*pixels.shape[:2], 1), 255, dtype=np.uint8),
                    ),
                    axis=-1,
                )
            pixels[invalid, 3] = 0
        return np.squeeze(pixels) if squeeze else pixels

    def metadata(self) -> Metadata:
        """Describe the JPEG 2000 container and the chosen display representation."""
        result = super().metadata()
        result.update(
            {
                "Format": "JPEG 2000",
                "Driver": self.dataset.driver,
                "View": "RGB composite"
                if self.composite
                else f"Band {self.band}",
                "Container": self.container,
            }
        )
        return result

    def output_info(self) -> JsonObject:
        """Expose composite and source-band choices without losing native values."""
        names = [
            self.dataset.descriptions[index] or f"Band {index + 1}"
            for index in range(self.dataset.count)
        ]
        if self.has_composite:
            names.insert(0, "RGB composite")
        return {
            "sourceSelectorLabel": "JPEG 2000 view",
            "rasterBand": self.selection,
            "rasterBandCount": len(names),
            "rasterBandNames": names,
            "supportsNativeSave": len(self.dataset.files) == 1,
        }


def raw_metadata(file_path: str) -> dict:
    """Describe original JPEG 2000 metadata without loading image sample arrays.

    Args:
        file_path: Local JP2 container or raw codestream.
    """
    from metadata_json import document

    with rasterio.open(file_path, driver=DRIVER) as source:
        return document(
            {
                "driver": source.driver,
                "profile": dict(source.profile),
                "CRS": source.crs.to_wkt() if source.crs else None,
                "transform": tuple(source.transform),
                "tags": {
                    namespace or "default": source.tags(ns=namespace)
                    for namespace in [None, *source.tag_namespaces()]
                },
                "bands": [
                    {
                        "index": index,
                        "dtype": source.dtypes[index - 1],
                        "description": source.descriptions[index - 1],
                        "color": source.colorinterp[index - 1].name,
                        "tags": source.tags(index),
                    }
                    for index in range(1, source.count + 1)
                ],
            }
        )
