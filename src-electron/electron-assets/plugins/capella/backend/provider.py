"""capella family detection and source-reader registration."""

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
        return False
    import rasterio
    from readers.native_slc import tiff_metadata

    try:
        with rasterio.open(file_path) as source:
            return tiff_metadata(source)[0] == "Capella"
    except rasterio.errors.RasterioIOError:
        return False


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.native_slc import open_tiff

    from source_adapter import SourceAdapter

    reader = open_tiff(file_path, max_pixels)
    return SourceAdapter(
        reader,
        sample_kind="detected" if reader.reader_type == "TIFF" else "complex",
    )


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    import rasterio
    from metadata_json import document

    with rasterio.open(file_path) as source:
        result = {
            "profile": dict(source.profile),
            "tags": {
                ns or "default": source.tags(ns=ns)
                for ns in [None, *source.tag_namespaces()]
            },
            "bands": {
                str(i): {
                    "tags": {
                        ns or "default": source.tags(i, ns=ns)
                        for ns in [None, *source.tag_namespaces(i)]
                    },
                    "description": source.descriptions[i - 1],
                }
                for i in range(1, source.count + 1)
            },
        }
    return document(result)
