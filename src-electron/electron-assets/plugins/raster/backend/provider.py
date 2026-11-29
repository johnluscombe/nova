"""Raster-owned numerical container recognition, selection, and decode settings."""

from __future__ import annotations
from pathlib import Path
from typing import Any


def worker_settings() -> Any:
    """Provide the raster decoder's legacy worker resource settings."""
    from raster.backend.readers import tiff

    return tiff


def matches(file_path: str) -> bool:
    """Recognize numerical rasters without claiming standard display images.

    Args:
        file_path: Local raster path.
    """
    if Path(file_path).suffix.lower() in (
        ".hdr",
        ".dat",
        ".img",
        ".bin",
        ".raw",
        ".bil",
        ".bip",
        ".bsq",
        ".sli",
        ".envi",
    ):
        return True
    with open(file_path, "rb") as source:
        return source.read(4) in (
            b"II*\x00",
            b"MM\x00*",
            b"II+\x00",
            b"MM\x00+",
        )


def open_reader(file_path: str, band: int, max_pixels: int) -> Any:
    """Open the selected numerical raster and expose native TIFF cropping.

    Args:
        file_path: Local container or paired raster entry.
        band: One-based source band.
        max_pixels: Maximum permitted source pixels, or zero for unlimited.
    """
    from raster.backend.readers import tiff
    from raster.backend.readers.envi import EnviReader
    from raster.backend.readers.geotiff import open_geotiff

    if Path(file_path).suffix.lower() not in (".tif", ".tiff"):
        return tiff.adapt_reader(EnviReader(file_path, max_pixels, band))
    return tiff.adapt_reader(
        open_geotiff(file_path, max_pixels, band)
        or tiff.TiffReader(file_path, max_pixels)
    )
