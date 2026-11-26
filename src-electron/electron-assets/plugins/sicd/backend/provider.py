"""sicd family detection and source-reader registration."""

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

    if Path(file_path).suffix.lower() not in (".sicd", ".nitf", ".ntf"):
        return False
    from sarpy.io.product.sidd import SIDDDetails
    from sarpy.io.general.base import SarpyIOError

    try:
        SIDDDetails(file_path)
        return False
    except (SarpyIOError, ValueError):
        return True


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers import sicd

    return sicd.open_reader(file_path)
