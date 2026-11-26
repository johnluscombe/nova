"""radarsat2 family detection and source-reader registration."""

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

    from readers.xml_sources import read_xml
    from lxml import etree

    root = read_xml(Path(file_path), format_name="RADARSAT").getroot()
    return etree.QName(root).localname == "product" and "/rs2" in (
        etree.QName(root).namespace or ""
    )


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.radarsat import RadarsatReader

    return RadarsatReader(file_path, band, max_pixels)
