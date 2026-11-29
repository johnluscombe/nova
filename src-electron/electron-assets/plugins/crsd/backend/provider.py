"""crsd family detection and source-reader registration."""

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
        return source.read(4) == b"CRSD"


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.crsd import CrsdReader

    from source_adapter import SourceAdapter

    reader = CrsdReader(file_path)
    from readers.crsd import image_metadata, image_axes

    return SourceAdapter(
        reader, metadata=lambda: image_metadata(reader), axes=image_axes
    )


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    import sarkit.crsd as crsd

    with open(file_path, "rb") as source:
        _, header = crsd.read_file_header(source)
        source.seek(int(header["XML_BLOCK_BYTE_OFFSET"]))
        xml = source.read(int(header["XML_BLOCK_SIZE"]))
    return {"format": "xml", "content": xml.decode("utf8")}
