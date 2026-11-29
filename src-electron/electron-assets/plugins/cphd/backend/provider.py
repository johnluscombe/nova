"""cphd family detection and source-reader registration."""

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

    with open(file_path, "rb") as source:
        return source.read(4) == b"CPHD"


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers import cphd

    from source_adapter import SourceAdapter

    reader = cphd.open_reader(file_path, band)
    return SourceAdapter(reader)


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    from sarpy.io.phase_history.cphd import CPHDDetails

    details = CPHDDetails(file_path)
    try:
        return {
            "format": "xml",
            "content": details.get_cphd_bytes().decode("utf8"),
        }
    finally:
        details.close()
