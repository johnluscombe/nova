"""iceye family detection and source-reader registration."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from contracts import PathInput, Reader


def matches(file_path: PathInput) -> bool:
    """Recognize this family's identity without reading image sample arrays.

    Args:
        file_path: Local source product or main annotation.
    """

    if Path(file_path).suffix.lower() in (".h5", ".hdf5"):
        from readers.iceye import is_iceye_hdf5

        return is_iceye_hdf5(file_path)
    import rasterio
    from readers.native_slc import tiff_metadata

    with rasterio.open(file_path) as source:
        return tiff_metadata(source)[0] == "ICEYE"


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.iceye import IceyeHdf5
    from readers.native_slc import open_tiff

    if Path(file_path).suffix.lower() in (".h5", ".hdf5"):
        return IceyeHdf5(file_path, max_pixels)
    return open_tiff(file_path, max_pixels)
