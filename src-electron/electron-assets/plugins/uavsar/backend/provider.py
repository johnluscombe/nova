"""uavsar family detection and source-reader registration."""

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

    return Path(file_path).suffix.lower() in (".ann", ".slc", ".mlc", ".grd")


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.uavsar import UavsarReader

    return UavsarReader(file_path, band, max_pixels)


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    from readers.uavsar import find_annotation

    annotation, _, _, _ = find_annotation(Path(file_path).resolve())
    return {"format": "text", "content": annotation.read_text()}
