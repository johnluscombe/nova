"""Format detection and shared metadata adapters for scientific source readers."""

from __future__ import annotations

import contextlib
import importlib
import sys
from pathlib import Path
from typing import TYPE_CHECKING

from constants import (
    CPHD_SIGNATURE,
    CRSD_SIGNATURE,
    DEFAULT_SOURCE_PIXEL_LIMIT,
    ENVI_EXTENSIONS,
    NISAR_EXTENSIONS,
    SAFE_MANIFEST_NAME,
    TIFF_SIGNATURES,
    UAVSAR_EXTENSIONS,
)
from enums import ReaderType
from reader_session import ReaderSession

from . import cphd, crsd, sicd, sidd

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
    """Load Raster's TIFF module only when TIFF data or TIFF limits are requested.

    Lazy loading keeps standalone Scientific Imagery overrides usable without a
    sibling Raster copy when they only process SICD, SIDD, CPHD, or CRSD sources.
    """

    plugins = str(Path(__file__).resolve().parents[3])
    if plugins not in sys.path:
        sys.path.insert(0, plugins)

    module = importlib.import_module("raster.backend.readers.tiff")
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
    """Detect the source container, probing SIDD before SICD when NITF embeds both.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    from .radarsat import RadarsatReader, is_radarsat_path

    if is_radarsat_path(file_path):
        return RadarsatReader(file_path, _tiff_band, _source_pixel_limit())

    from .terrasar import TerraSarReader, is_terrasar_path

    if is_terrasar_path(file_path):
        return TerraSarReader(
            file_path,
            _tiff_band,
            _source_pixel_limit(),
        )

    from .palsar import PalsarReader, is_palsar_path

    if is_palsar_path(file_path):
        return PalsarReader(
            file_path,
            _tiff_band,
            _source_pixel_limit(),
        )

    if Path(file_path).suffix.lower() in UAVSAR_EXTENSIONS:
        from .uavsar import UavsarReader

        return UavsarReader(
            file_path,
            _tiff_band,
            _source_pixel_limit(),
        )

    if Path(file_path).suffix.lower() in NISAR_EXTENSIONS:
        from .cosmo import CosmoReader, is_cosmo_hdf5

        if is_cosmo_hdf5(file_path):
            return CosmoReader(file_path, _tiff_band, _source_pixel_limit())

        from .native_slc import IceyeHdf5, is_iceye_hdf5
        from .nisar import NisarReader

        if is_iceye_hdf5(file_path):
            return IceyeHdf5(
                file_path,
                _source_pixel_limit(),
            )

        return NisarReader(file_path, _tiff_band)

    if Path(file_path).suffix.lower() in ENVI_EXTENSIONS:
        tiff = get_tiff_reader()
        from raster.backend.readers.envi import EnviReader

        return EnviReader(file_path, tiff.MAX_TIFF_PIXELS, _tiff_band)

    if Path(file_path).name.lower() == SAFE_MANIFEST_NAME:
        from . import sentinel1

        return sentinel1.open_reader(
            file_path,
            _tiff_band,
            _source_pixel_limit(),
        )

    with open(file_path, "rb") as source:
        signature = source.read(4)

    if signature == CRSD_SIGNATURE:
        return crsd.CrsdReader(file_path)

    if signature == CPHD_SIGNATURE:
        return cphd.open_reader(file_path)

    if signature in TIFF_SIGNATURES:
        tiff = get_tiff_reader()
        from raster.backend.readers.geotiff import open_geotiff

        from .native_slc import open_tiff

        native = open_tiff(file_path, tiff.MAX_TIFF_PIXELS)
        if native is not None:
            return native

        return open_geotiff(
            file_path, tiff.MAX_TIFF_PIXELS, _tiff_band
        ) or tiff.TiffReader(file_path)

    from sarpy.io.general.base import SarpyIOError

    try:
        details = sidd.read_details(file_path)
    except (SarpyIOError, ValueError):
        return sicd.open_reader(file_path)

    return sidd.open_reader(details)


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
    """Return SICD metadata or a CPHD/CRSD matrix adapter without inventing calibration.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    if reader.reader_type == ReaderType.TERRASAR:
        from .terrasar import complex_metadata

        return complex_metadata(reader)

    if reader.reader_type == ReaderType.PALSAR:
        from .palsar import complex_metadata

        return complex_metadata(reader)

    if reader.reader_type == ReaderType.UAVSAR:
        from .uavsar import complex_metadata

        return complex_metadata(reader)

    if reader.reader_type == ReaderType.NATIVE_SLC:
        from .native_slc import complex_metadata

        return complex_metadata(reader)

    if reader.reader_type == ReaderType.NISAR:
        from . import nisar

        return nisar.complex_metadata(reader)

    if reader.reader_type == ReaderType.SENTINEL1:
        from . import sentinel1

        return sentinel1.complex_metadata(reader)

    if reader.reader_type == ReaderType.CRSD:
        return crsd.complex_metadata(reader)

    if reader.reader_type == ReaderType.CPHD:
        return cphd.complex_metadata(reader)

    return reader.get_sicds_as_tuple()[0]


def image_metadata(metadata: ScientificMetadata) -> Metadata:
    """Describe formed SICD imagery, CPHD phase history, or CRSD receive signals.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    if hasattr(metadata, "terrasar"):
        return metadata.terrasar.metadata()

    if hasattr(metadata, "palsar"):
        return metadata.palsar.metadata()

    if hasattr(metadata, "uavsar"):
        return metadata.uavsar.metadata()

    if hasattr(metadata, "native_slc"):
        return metadata.native_slc.metadata()

    if hasattr(metadata, "nisar"):
        return metadata.nisar.metadata()

    if hasattr(metadata, "sentinel1"):
        return metadata.sentinel1.metadata()

    if hasattr(metadata, "received_signal"):
        return crsd.image_metadata(metadata.received_signal)

    if hasattr(metadata, "phase_history"):
        return cphd.cphd_metadata(metadata.phase_history)

    return sicd.image_metadata(metadata)


def image_axes(metadata: ScientificMetadata) -> ImageAxes | None:
    """Preserve SICD spatial axes and CPHD/CRSD vector/sample index axes.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    if hasattr(metadata, "terrasar"):
        return metadata.terrasar.axes()

    if hasattr(metadata, "palsar"):
        return metadata.palsar.axes()

    if hasattr(metadata, "uavsar"):
        return metadata.uavsar.axes()

    if hasattr(metadata, "native_slc"):
        return metadata.native_slc.axes()

    if hasattr(metadata, "nisar"):
        return metadata.nisar.axes()

    if hasattr(metadata, "sentinel1"):
        return None

    if hasattr(metadata, "received_signal"):
        return crsd.image_axes()

    if hasattr(metadata, "phase_history"):
        return cphd.image_axes()

    return sicd.image_axes(metadata)
