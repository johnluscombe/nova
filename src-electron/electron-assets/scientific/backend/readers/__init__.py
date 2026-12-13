"""Format detection and shared metadata adapters for scientific source readers."""

from __future__ import annotations
import contextlib
from typing import TYPE_CHECKING
from constants import (
    DEFAULT_SOURCE_PIXEL_LIMIT,
)
from reader_session import ReaderSession
from .registry import provider_directories

# Family-owned modules retain the shared reader package for reusable helpers.
__path__.extend(
    str(folder / "backend/readers")
    for folder in provider_directories()
    if (folder / "backend/readers").is_dir()
)


if TYPE_CHECKING:
    from collections.abc import Iterator
    from types import ModuleType
    from contracts import (
        ImageAxes,
        Metadata,
        PathInput,
        Reader,
        ReaderFactory,
        ScientificMetadata,
    )

_tiff_pixel_limit = None
_tiff_band = 1


def set_tiff_band(band: int) -> None:
    """Select a one-based GeoTIFF band for this isolated worker request.

    Args:
        band: One-based source band index.
    """

    global _tiff_band
    if type(band) is not int or band < 1:
        raise ValueError("GeoTIFF band must be a positive integer")

    _tiff_band = band


def set_tiff_pixel_limit(limit: int | None) -> None:
    """Retain the worker's TIFF setting without loading a TIFF decoder for radar inputs.

    Args:
        limit: Maximum permitted source size.
    """

    global _tiff_pixel_limit
    _tiff_pixel_limit = limit


def get_tiff_reader() -> ModuleType:
    """Resolve the provider-supplied legacy decoder settings service.

    The compatibility entry point delegates resource policy to an installed provider.
    """

    from .registry import worker_settings

    module = worker_settings()
    if _tiff_pixel_limit is not None:
        module.MAX_TIFF_PIXELS = _tiff_pixel_limit

    return module


@contextlib.contextmanager
def tiff_decode_guard() -> Iterator[None]:
    """Enter Raster's Pillow decode guard only for TIFF operations."""

    with get_tiff_reader().tiff_decode_guard():
        yield


def _source_pixel_limit() -> int:
    """Resolve the worker limit while preserving zero as an explicitly disabled limit."""

    return (
        _tiff_pixel_limit
        if _tiff_pixel_limit is not None
        else DEFAULT_SOURCE_PIXEL_LIMIT
    )


def open_image_reader(file_path: PathInput) -> Reader:
    """Open a source using its installed provider.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    from .registry import open_family

    reader = open_family(file_path, _tiff_band, _source_pixel_limit())
    if reader is not None:
        return reader

    raise ValueError(
        "No installed scientific product family recognizes this file"
    )


def reader_session(
    file_path: PathInput, opener: ReaderFactory | None = None
) -> ReaderSession:
    """Create a resource-owning context around any supported reader factory.

    Args:
        file_path: Local source product path.
        opener: Optional alternate factory, such as the injectable crop reader.

    Returns:
        A session that opens on entry and closes its reader on every exit path.
    """

    return ReaderSession(
        file_path, open_image_reader if opener is None else opener
    )


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Return the provider's interpretation or a generic uncalibrated matrix.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    if hasattr(reader, "scientific_metadata"):
        return reader.scientific_metadata()

    from types import SimpleNamespace

    height, width = reader.get_data_size_as_tuple()[0]
    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width),
        nova_reader=reader,
    )


def image_metadata(metadata: ScientificMetadata) -> Metadata:
    """Return provider-owned metadata through the shared interpretation contract.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    if hasattr(metadata, "nova_reader"):
        return dict(metadata.nova_reader.metadata())

    return {}


def image_axes(metadata: ScientificMetadata) -> ImageAxes | None:
    """Return provider-owned axes through the shared interpretation contract.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    if hasattr(metadata, "nova_reader"):
        return (
            metadata.nova_reader.axes()
            if hasattr(metadata.nova_reader, "axes")
            else None
        )

    return None


def identify_image(file_path: PathInput) -> str:
    """Identify the owning family without reading source raster samples.

    Args:
        file_path: Local source product or entry annotation.
    """

    with reader_session(file_path) as reader:
        return getattr(reader, "nova_family", "raster")
