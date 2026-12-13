"""Nova presentation adapter for shared GeoTIFF source reading."""

from __future__ import annotations
from typing import Any
from scientific_io_core.types import PathInput
from scientific_io_raster import reader as _source

JsonObject = dict[str, Any]


class GeoTiffReader(_source.GeoTiffReader):
    """Add Nova's band selector to shared source access."""

    reader_type = "TIFF"

    def output_info(self) -> JsonObject:
        """Describe the source-band selector independently from the renderer."""
        return {"sourceSelectorLabel": "GeoTIFF band"}


def open_geotiff(
    file_path: PathInput, max_pixels: int, band: int = 1
) -> _source.GeoTiffReader | None:
    """Retain Nova capabilities when recognizing a georeferenced raster.

    Args:
        file_path: Local raster container to inspect.
        max_pixels: Maximum source pixel count; zero disables the bound.
        band: One-based selected source band.

    Returns:
        A source reader with Nova capabilities, or None for an ordinary raster.
    """
    source = _source.open_geotiff(file_path, max_pixels, band)
    if source is None:
        return None
    source.reader_type = "TIFF"
    source.output_info = lambda: {"sourceSelectorLabel": "GeoTIFF band"}
    return source
