"""Shared format names, driver identifiers, and labels owned by Raster."""

from typing import Final

FORMAT_TIFF: Final = "TIFF"
FORMAT_ENVI: Final = "ENVI"


# Decode limits, metadata bounds, and copy buffers.
RASTER_BLOCK_COLUMNS: Final = 65536
COPY_BLOCK_BYTES: Final = 8 * 1024 * 1024
